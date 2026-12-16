import {
  AbstractMesh,
  AssetContainer,
  Color3,
  DynamicTexture,
  Mesh,
  PBRMaterial,
  Quaternion,
  Scene,
  ShadowGenerator,
  Texture,
  TransformNode,
  VertexData,
} from '@babylonjs/core';
import {
  CAR_SPECS,
  type CarControlFlags,
  type CarHandlingTuning,
  type CarInputState,
  ChallengerMechanicsController,
  DEFAULT_HANDLING_TUNING,
  type DriveMode,
  extractCarRig,
  isCarShadowCasterMesh,
  normalizeHandlingTuning,
  type VehicleSpec,
} from './carMechanics';
import type { CollisionSparkEvent } from './collisionSparks';
import type { DestructibleVehicleCollider } from './destructibleProps';
import type { ExhaustVehicleSource } from './exhaustSmoke';
import type { SkidVehicleSource } from './skidMarks';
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
} from './mapLayout';
import { aplicarEstiloLowPoly, criarSombraContato } from './worldMap';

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

interface NpcSpec {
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

const NPC_SPECS: NpcSpec[] = [
  {
    id: 1,
    name: 'Vortex #17',
    cssHex: '#f97316',
    startX: -3.0,
    startZ: 14.5,
    baseTopSpeedMs: 67.4,
    cornerSkill: 1.135,
    preferredLane: 2.1,
    aggression: 0.96,
    brakingBias: 1.12,
    defensiveness: 0.90,
    consistency: 0.98,
  },
  {
    id: 2,
    name: 'Plum Fury #44',
    cssHex: '#a855f7',
    startX: 3.0,
    startZ: 9.5,
    baseTopSpeedMs: 66.5,
    cornerSkill: 1.115,
    preferredLane: -2.1,
    aggression: 0.84,
    brakingBias: 1.09,
    defensiveness: 0.96,
    consistency: 0.99,
  },
  {
    id: 3,
    name: 'Venom #08',
    cssHex: '#84cc16',
    startX: -3.0,
    startZ: -6.5,
    baseTopSpeedMs: 65.6,
    cornerSkill: 1.095,
    preferredLane: 1.9,
    aggression: 0.80,
    brakingBias: 1.07,
    defensiveness: 0.88,
    consistency: 0.98,
  },
  {
    id: 4,
    name: 'Cobalt #23',
    cssHex: '#3b82f6',
    startX: 3.0,
    startZ: -11.5,
    baseTopSpeedMs: 64.6,
    cornerSkill: 1.075,
    preferredLane: -1.9,
    aggression: 0.70,
    brakingBias: 1.05,
    defensiveness: 0.85,
    consistency: 0.98,
  },
];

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
  NPC_SPECS.map((spec) => [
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
      topSpeedScale: 1.0,
      accelerationScale: 1.0,
      cornerSkillScale: 1.0,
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
  rubberBandStrength: 1.0,
  slowdownWhenAhead: 0.0,
  slipstreamBoostScale: 1.0,
  cornerSkillScale: 1.0,
  lateralGripScale: 1.0,
  driftTendencyScale: 0.20,
  brakeForceScale: 1.60,
  brakeMarginScale: 0.76,
  steerResponseScale: 1.70,
  racingLineAdherence: 1.25,
  tractionControlAssist: 1.50,
  aggressionScale: 1.0,
  defensivenessScale: 1.0,
  overtakeGapMinScale: 0.68,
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

const NPC_VEHICLE_SPEC: VehicleSpec = {
  ...CAR_SPECS.challenger,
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

function evalNpcAccelAtSpeed(speedMs: number, torqueScale = 1.0): number {
  const gears = NPC_VEHICLE_SPEC.gearMaxSpeeds;
  const torques = NPC_VEHICLE_SPEC.gearTorque;
  const v = Math.max(0, speedMs);
  let gIdx = gears.length - 1;
  for (let i = 0; i < gears.length; i++) {
    if (v <= gears[i] * 1.02) {
      gIdx = i;
      break;
    }
  }
  const maxG = gears[gIdx] * 1.05;
  const ratio = clamp(v / Math.max(1, maxG), 0, 1);
  const rpmRatio = clamp(0.15 + 0.85 * ratio, 0.15, 1.0);
  let curve = 1.0;
  if (rpmRatio < 0.55) {
    curve = 0.74 + 0.38 * Math.sin(((rpmRatio - 0.15) / 0.4) * Math.PI * 0.5);
  } else if (rpmRatio <= 0.82) {
    const mid = 1.0 - Math.abs((rpmRatio - 0.685) / 0.135);
    curve = 1.1 + 0.04 * Math.max(0, mid);
  } else {
    const t = (rpmRatio - 0.82) / 0.18;
    curve = 1.1 - 0.18 * t * t;
  }
  const aeroFade = ratio > 0.94 ? clamp((1.0 - ratio) / 0.06, 0.15, 1.0) : 1.0;
  const aeroDrag = 0.00062 * v * v + 0.022 * v;
  return Math.max(0.5, torques[gIdx] * 1.15 * torqueScale * curve * aeroFade - aeroDrag);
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
  },
): void {
  const N = nodes.length;
  if (N === 0) return;

  const topSpeed = options?.topSpeedMs ?? NPC_VEHICLE_SPEC.gearMaxSpeeds[5] * 1.05;
  const baseLatAccel = options?.maxLatAccelMs2 ?? NPC_VEHICLE_SPEC.peakLatAccel.sport * 0.3701;
  const baseBrakeDecel = options?.brakeDecelMs2 ?? 10.0;
  const torqueScale = options?.torqueScale ?? 1.0;

  const speeds = new Float64Array(N);

  // Pass 0: Pure lateral cornering speed envelope v <= sqrt(a_lat / kappa)
  for (let i = 0; i < N; i++) {
    const node = nodes[i];
    const latCap = node.onBridge ? baseLatAccel * 0.94 : baseLatAccel;
    const k = Math.max(1e-6, node.curvature);
    const vCorner = Math.min(topSpeed, Math.sqrt(latCap / k));
    node.maxCornerSpeed = vCorner;
    speeds[i] = vCorner;
  }

  // Pass 1: Backward Braking Pass (2 full closed loops for seamless wrap-around at s=0)
  for (let lap = 0; lap < 2; lap++) {
    for (let i = N - 1; i >= 0; i--) {
      const next = (i + 1) % N;
      const node = nodes[i];
      const vNext = speeds[next];
      const latCap = node.onBridge ? baseLatAccel * 0.94 : baseLatAccel;
      const brakeCap = node.onBridge ? baseBrakeDecel * 0.91 : baseBrakeDecel;
      const latUse = Math.min(0.88, (vNext * vNext * node.curvature) / latCap);
      const availBrake = brakeCap * Math.sqrt(Math.max(0.20, 1.0 - latUse * latUse));
      const vBrake = Math.sqrt(vNext * vNext + 2.0 * availBrake * node.ds);
      if (vBrake < speeds[i]) {
        speeds[i] = vBrake;
      }
    }
  }

  // Pass 2: Forward Acceleration Pass (2 full closed loops using realistic V8 gear torque curve)
  for (let lap = 0; lap < 2; lap++) {
    for (let i = 0; i < N; i++) {
      const next = (i + 1) % N;
      const node = nodes[i];
      const vCurr = speeds[i];
      const latCap = node.onBridge ? baseLatAccel * 0.94 : baseLatAccel;
      const latUse = Math.min(0.90, (vCurr * vCurr * node.curvature) / latCap);
      const engineAccel = evalNpcAccelAtSpeed(vCurr, torqueScale);
      const availAccel = engineAccel * Math.sqrt(Math.max(0.22, 1.0 - latUse * latUse));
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

function sampleRacingLineAtS(
  nodes: RacingNode[],
  totalLen: number,
  targetS: number,
  out: RacingLineSample,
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
  out.targetSpeed = a.targetSpeed + (b.targetSpeed - a.targetSpeed) * frac;
}

interface NearbyCarSample {
  ahead: number;
  relLat: number;
  obsOffsetFromLine: number;
  speed: number;
  isPlayer: boolean;
}

type NpcDriveState = 'GRID_HOLD' | 'LAUNCH' | 'RACING' | 'OVERTAKE' | 'RECOVERY';

interface NpcCarInstance {
  spec: NpcSpec;
  controller: ChallengerMechanicsController;
  paintMat: PBRMaterial | null;
  blobShadow: Mesh;
  shadowCasters: AbstractMesh[];
  inShadowRange: boolean;
  runtimeEnabled: boolean;
  driveState: NpcDriveState;
  prevX: number;
  prevZ: number;
  trackIdx: number;
  nodeIdx: number;
  tacticalLaneOffset: number;
  passOffset: number | null;
  passLockTimer: number;
  defendOffset: number;
  defendLockTimer: number;
  slipstreamTimer: number;
  inPlayerSlipstreamTimer: number;
  stuckTimer: number;
  recoveryTimer: number;
  postRecoveryTimer: number;
  nemesisBoost: number;
  completedLaps: number;
  lapProgress: number;
  prevLapProgress: number;
  checkpointMask: number;
  lastInput: CarInputState;
  lastRpm: number;
  lastGear: number;
  prevThrottle: number;
  backfireCooldown: number;
  heatBurst: number;
}

export class NpcRacerManager {
  private npcs: NpcCarInstance[] = [];
  private exhaustSourcesBuf: ExhaustVehicleSource[] = [];
  private skidSourcesBuf: SkidVehicleSource[] = [];
  private destructibleCollidersBuf: DestructibleVehicleCollider[] = [];
  private telemetryDotsBuf: NpcTelemetryDot[] = [];
  private audioSourcesBuf: NpcAudioSource[] = [];
  private sparkEventsBuf: CollisionSparkEvent[] = [];
  private nearbyCarsBuf: NearbyCarSample[] = Array.from({ length: 6 }, () => ({
    ahead: 0,
    relLat: 0,
    obsOffsetFromLine: 0,
    speed: 0,
    isPlayer: false,
  }));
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
  private raceElapsed = 0;
  private playerWpHint = 0;
  private playerTotalProgress = 0;
  private currSampleBuf: RacingLineSample = createRacingSampleBuf();
  private aimSampleBuf: RacingLineSample = createRacingSampleBuf();
  private brakeSampleBuf: RacingLineSample = createRacingSampleBuf();
  private ahead38SampleBuf: RacingLineSample = createRacingSampleBuf();
  private ffPrevSampleBuf: RacingLineSample = createRacingSampleBuf();
  private ffNextSampleBuf: RacingLineSample = createRacingSampleBuf();
  private racingLineMesh: Mesh | null = null;
  private racingLineMat: PBRMaterial | null = null;
  private racingLineTex: DynamicTexture | null = null;
  private playerAutopilotNodeIdx = 0;
  private playerAutopilotElapsed = 0;
  private playerAutopilotPassOffset: number | null = null;
  private playerAutopilotPassLock = 0;
  private playerAutopilotTacticalOffset = 0;
  private playerAutopilotStuckTimer = 0;
  private playerAutopilotRecoveryTimer = 0;
  private playerAutopilotPostRecoveryTimer = 0;
  private playerAutopilotSteer = 0;
  private playerAutopilotBrake = 0;

  constructor(
    scene: Scene,
    container: AssetContainer,
    shadowGenerator: ShadowGenerator | null = null,
    isSoftwareGl = false,
    initialTuning?: Partial<NpcTuningConfig> | null,
  ) {
    this.isSoftwareGl = isSoftwareGl;
    if (initialTuning) {
      this.tuning = normalizeNpcTuning(initialTuning);
    }
    this.racingNodes = buildGlobalRacingLine();
    const lastNode = this.racingNodes[this.racingNodes.length - 1];
    this.totalLineLen = lastNode ? lastNode.s + lastNode.ds : getCircuitLength();
    this.createRacingLineMesh(scene);
    this.spawnNpcs(scene, container, shadowGenerator);
    this.applyTuningSideEffects();
  }

  public getRacingNodes(): readonly RacingNode[] {
    return this.racingNodes;
  }

  private createRacingLineMesh(scene: Scene) {
    const nodes = this.racingNodes;
    const N = nodes.length;
    if (N === 0) return;

    const ribbonHalfW = 0.28;
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const avgStep = getCircuitLength() / N;
    const brakeLookNodes = Math.max(8, Math.round(52 / avgStep));

    for (let i = 0; i <= N; i++) {
      const node = nodes[i % N];
      const lx = node.x - node.rightX * ribbonHalfW;
      const lz = node.z - node.rightZ * ribbonHalfW;
      const rx = node.x + node.rightX * ribbonHalfW;
      const rz = node.z + node.rightZ * ribbonHalfW;
      const ly = driveSurfaceHeightAt(lx, lz).y + 0.012;
      const ry = driveSurfaceHeightAt(rx, rz).y + 0.012;

      positions.push(lx, ly, lz, rx, ry, rz);
      const vCoord = (i === N ? getCircuitLength() : node.s) * 0.24;
      uvs.push(0, vCoord, 1, vCoord);

      // Color gradient directly driven by the 2-pass physical speed planner:
      // cyan/emerald on full-throttle straights -> amber on trail/lift -> crimson in braking zones
      const vNext = nodes[(node.index + 1) % N].targetSpeed;
      const instantDecel = (node.targetSpeed * node.targetSpeed - vNext * vNext) / (2 * Math.max(0.2, node.ds));
      let peakDropRatio = clamp(instantDecel / 8.5, 0, 1);
      for (let k = 1; k <= brakeLookNodes; k++) {
        const aheadNode = nodes[(node.index + k) % N];
        const drop = (node.targetSpeed - aheadNode.targetSpeed) / Math.max(12, node.targetSpeed);
        const w = 1.0 - (k / brakeLookNodes) * 0.55;
        const score = clamp(drop * 2.1 * w, 0, 1);
        if (score > peakDropRatio) peakDropRatio = score;
      }

      const heat = clamp(peakDropRatio, 0, 1);
      let cr: number;
      let cg: number;
      let cb: number;
      let ca: number;
      if (heat < 0.45) {
        const u = heat / 0.45;
        cr = 0.08 + (0.96 - 0.08) * u;
        cg = 0.90 + (0.76 - 0.90) * u;
        cb = 0.72 + (0.14 - 0.72) * u;
        ca = 0.68 + 0.12 * u;
      } else {
        const u = (heat - 0.45) / 0.55;
        cr = 0.96 + (0.98 - 0.96) * u;
        cg = 0.76 + (0.18 - 0.76) * u;
        cb = 0.14 + (0.14 - 0.14) * u;
        ca = 0.80 + 0.10 * u;
      }
      colors.push(cr, cg, cb, ca, cr, cg, cb, ca);

      if (i < N) {
        const b = i * 2;
        indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }

    const lineMesh = new Mesh('npcOptimalRacingLine', scene);
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: false });
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.colors = colors;
    vd.indices = indices;
    vd.applyToMesh(lineMesh, false);
    lineMesh.hasVertexAlpha = true;
    lineMesh.receiveShadows = true;
    lineMesh.isPickable = false;
    lineMesh.disableEdgesRendering();

    const tex = new DynamicTexture('npcRacingLineTex', { width: 64, height: 64 }, scene, true);
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, 64, 64);

    const grad = ctx.createLinearGradient(0, 0, 64, 0);
    grad.addColorStop(0.0, 'rgba(255,255,255,0.0)');
    grad.addColorStop(0.16, 'rgba(255,255,255,0.78)');
    grad.addColorStop(0.42, 'rgba(255,255,255,0.92)');
    grad.addColorStop(0.50, 'rgba(255,255,255,1.0)');
    grad.addColorStop(0.58, 'rgba(255,255,255,0.92)');
    grad.addColorStop(0.84, 'rgba(255,255,255,0.78)');
    grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.moveTo(14, 48);
    ctx.lineTo(32, 16);
    ctx.lineTo(50, 48);
    ctx.lineTo(42, 48);
    ctx.lineTo(32, 29);
    ctx.lineTo(22, 48);
    ctx.closePath();
    ctx.fill();

    tex.update();
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.hasAlpha = true;

    const mat = new PBRMaterial('npcRacingLineMat', scene);
    mat.albedoTexture = tex;
    mat.albedoColor = Color3.White();
    mat.emissiveColor = Color3.Black();
    mat.roughness = 0.85;
    mat.metallic = 0.0;
    mat.directIntensity = 1.4;
    mat.environmentIntensity = 0.6;
    mat.specularIntensity = 0.12;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.zOffset = -4;
    mat.maxSimultaneousLights = 4;

    lineMesh.material = mat;
    this.racingLineMesh = lineMesh;
    this.racingLineMat = mat;
    this.racingLineTex = tex;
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

  private isNpcActive(index: number, npc: NpcCarInstance): boolean {
    if (!this.tuning.enabled) return false;
    if (index >= this.tuning.activeCount) return false;
    const profile = this.tuning.perNpc[npc.spec.id];
    return profile ? profile.enabled : true;
  }

  private buildControllerHandlingTuning(npc: NpcCarInstance, nemesisCatchup = 0): CarHandlingTuning {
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
      nitroPowerScale: 1.0,
      suspensionStiffnessScale: 1.0,
      topSpeedScale: clamp(this.tuning.topSpeedScale * indTop * (1.0 + nemesisCatchup * 0.05), 0.7, 1.4),
      engineTorqueScale: clamp(this.tuning.accelerationScale * indAccel * (1.0 + nemesisCatchup * 0.20), 0.6, 1.6),
      lateralGripScale: clamp(this.tuning.lateralGripScale * indCorner * (1.0 + nemesisCatchup * 0.16), 0.55, 1.5),
      driftSlideScale: clamp(this.tuning.driftTendencyScale, 0.2, 1.7),
      maxDriftAngleScale: clamp(0.55 + this.tuning.driftTendencyScale * 0.5, 0.6, 1.8),
      stabilityControl: clamp(this.tuning.tractionControlAssist, 0.0, 1.5),
      launchWheelspinScale: clamp((1.0 - Math.min(1.0, this.tuning.tractionControlAssist)) * 0.55, 0.0, 0.85),
      brakeForceScale: clamp(this.tuning.brakeForceScale, 0.6, 1.6),
      trailBrakeTurnIn: isDrift ? 1.25 : 0.75,
      weightTransferScale: isDrift ? 1.15 : 0.40,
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
    npc.passLockTimer = 0;
    npc.defendOffset = 0;
    npc.defendLockTimer = 0;
    npc.slipstreamTimer = 0;
    npc.inPlayerSlipstreamTimer = 0;
    npc.stuckTimer = 0;
    npc.recoveryTimer = 0;
    npc.postRecoveryTimer = 0;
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
        npc.paintMat.albedoColor = Color3.FromHexString(profile.cssHex);
      }
      npc.nemesisBoost = 0;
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
      const inst = container.instantiateModelsToScene(
        (name) => `${prefix}${name}`,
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
            painted.albedoColor = Color3.FromHexString(spec.cssHex);
            painted.roughness = 0.266;
            painted.metallic = 0.2;
            painted.environmentIntensity = 0.504;
            painted.directIntensity = 1.26;
            painted.specularIntensity = 1.26;
            painted.enableSpecularAntiAliasing = true;
            painted.clearCoat.isEnabled = false;
            customMatCache.set(m.name, painted);
          }
          node.material = painted;
        } else if (m.name === 'Lamp_Headlight') {
          let hl = customMatCache.get(m.name);
          if (!hl) {
            hl = m.clone(`${prefix}Headlight`);
            hl.emissiveColor = Color3.FromHexString('#fff2d4');
            hl.emissiveIntensity = 1.6;
            hl.enableSpecularAntiAliasing = true;
            customMatCache.set(m.name, hl);
          }
          node.material = hl;
        } else if (m.name === 'Lamp_Taillight') {
          let tl = customMatCache.get(m.name);
          if (!tl) {
            tl = m.clone(`${prefix}Taillight`);
            tl.albedoColor = Color3.FromHexString('#420200');
            tl.emissiveColor = Color3.FromHexString('#b80a00');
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

      const controller = new ChallengerMechanicsController(
        rig,
        scene,
        this.isSoftwareGl,
        NPC_VEHICLE_SPEC,
        {
          enableHeadlightSpots: false,
          initialX: spec.startX,
          initialZ: spec.startZ,
          physPrefix: prefix,
        },
      );

      const blobShadow = criarSombraContato(scene, 2.78, 5.6);
      blobShadow.parent = rig.root;
      blobShadow.position.set(0, 0.02, 0);
      blobShadow.rotationQuaternion = Quaternion.Identity();

      const idleInput: CarInputState = {
        throttle: 0,
        brake: 0,
        steerInput: 0,
        handbrake: true,
        revBlip: false,
        nitro: false,
        slipstreamDraft: 0,
      };
      controller.setNightFactor(this.nightFactor);
      controller.postPhysicsSync(1 / 60, idleInput, this.npcFlags, this.isSoftwareGl, true);

      const npcShadowCasters: AbstractMesh[] = [];
      const inShadowRange =
        Boolean(shadowGenerator) &&
        Math.abs(spec.startX) <= 34 &&
        Math.abs(spec.startZ) <= 34;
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
      this.npcs.push({
        spec,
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
        passLockTimer: 0,
        defendOffset: 0,
        defendLockTimer: 0,
        slipstreamTimer: 0,
        inPlayerSlipstreamTimer: 0,
        stuckTimer: 0,
        recoveryTimer: 0,
        postRecoveryTimer: 0,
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
      });
    }
  }

  public updateShadowCasters(
    playerX: number,
    playerZ: number,
    shadowGenerator: ShadowGenerator | null,
  ) {
    if (!shadowGenerator) return;
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const dx = Math.abs(npc.controller.pos.x - playerX);
      const dz = Math.abs(npc.controller.pos.z - playerZ);
      const inRange = npc.runtimeEnabled && dx <= 34 && dz <= 34;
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
    this.raceElapsed = 0;
    this.playerWpHint = 0;
    this.playerTotalProgress = 0;
    this.playerAutopilotNodeIdx = 0;
    this.playerAutopilotElapsed = 0;
    this.playerAutopilotPassOffset = null;
    this.playerAutopilotPassLock = 0;
    this.playerAutopilotTacticalOffset = 0;
    this.playerAutopilotStuckTimer = 0;
    this.playerAutopilotRecoveryTimer = 0;
    this.playerAutopilotPostRecoveryTimer = 0;
    this.playerAutopilotSteer = 0;
    this.playerAutopilotBrake = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (this.isNpcActive(i, npc)) {
        npc.runtimeEnabled = true;
        npc.controller.rig.root.setEnabled(true);
        npc.blobShadow.setEnabled(true);
        this.resetSingleNpcInstance(npc);
      } else {
        npc.runtimeEnabled = false;
        npc.controller.rig.root.setEnabled(false);
        npc.blobShadow.setEnabled(false);
        npc.controller.syncExternalPose(9000 + i * 60, 9000 + i * 60, 0, 0);
      }
    }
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
    const isDriftMode = this.tuning.driveMode === 'drift';
    const isSportMode = this.tuning.driveMode === 'sport';
    const nodes = this.racingNodes;
    const nodeCount = nodes.length;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc.runtimeEnabled) continue;
      const ctrl = npc.controller;
      const profile = this.tuning.perNpc[npc.spec.id];
      npc.prevX = ctrl.pos.x;
      npc.prevZ = ctrl.pos.z;

      if (!effectiveRaceStarted || nodeCount === 0) {
        npc.driveState = 'GRID_HOLD';
        npc.stuckTimer = 0;
        npc.recoveryTimer = 0;
        npc.postRecoveryTimer = 0;
        npc.lastInput.throttle = 0;
        npc.lastInput.brake = 0;
        npc.lastInput.steerInput = 0;
        npc.lastInput.handbrake = true;
        npc.lastInput.revBlip = false;
        npc.lastInput.nitro = false;
        npc.lastInput.slipstreamDraft = 0;
        ctrl.prePhysicsStep(safeDt, npc.lastInput, this.npcFlags);
        continue;
      }

      if (isLaunchInstant) {
        npc.lastInput.brake = 0;
        npc.lastInput.handbrake = false;
        npc.lastInput.throttle = 1.0;
      }

      // Modo Nemesis & Pro Pace: zero slowdown ahead (slowdownWhenAhead=0.0) + calibrated catchup grip/torque
      const npcTotalProg = npc.completedLaps + npc.lapProgress;
      const progDiff = this.playerTotalProgress - npcTotalProg;
      const nemesisActive =
        this.raceElapsed > 2.2 && progDiff > 0.008 && this.tuning.rubberBandStrength > 0.01;
      const effectiveRubberBand = nemesisActive
        ? Math.max(this.tuning.rubberBandStrength, 1.35)
        : this.tuning.rubberBandStrength;
      const rawCatchup =
        this.raceElapsed > 2.2 && progDiff > 0.008
          ? clamp(0.25 + ((progDiff - 0.008) / 0.045) * 0.75, 0.25, 1.0)
          : 0;
      const catchupNorm = clamp(rawCatchup * effectiveRubberBand, 0, 1.5);
      if (Math.abs(catchupNorm - npc.nemesisBoost) > 0.02) {
        npc.nemesisBoost = catchupNorm;
        ctrl.setHandlingTuning(this.buildControllerHandlingTuning(npc, catchupNorm));
      }
      const aheadSlowNorm =
        this.raceElapsed > 3.0 && progDiff < -0.025 && this.tuning.slowdownWhenAhead > 0
          ? clamp((-progDiff - 0.025) / 0.10, 0, 1) * this.tuning.slowdownWhenAhead
          : 0;

      // 1. Project car continuously onto the global RacingNode[] curve
      npc.nodeIdx = findNearestRacingNodeIdx(nodes, ctrl.pos.x, ctrl.pos.z, npc.nodeIdx);
      const nearestNode = nodes[npc.nodeIdx];
      const alongNode =
        (ctrl.pos.x - nearestNode.x) * nearestNode.tanX +
        (ctrl.pos.z - nearestNode.z) * nearestNode.tanZ;
      const currS =
        (((nearestNode.s + alongNode) % this.totalLineLen) + this.totalLineLen) % this.totalLineLen;
      sampleRacingLineAtS(nodes, this.totalLineLen, currS, this.currSampleBuf);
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

      // Measure upcoming curvature & signed turn direction over ~38m along the racing line
      let peakUpcomingCurv = curr.curvature;
      let peakUpcomingSignedCurv = curr.signedCurvature;
      let scanDist = 0;
      for (let step = 1; step < 32 && scanDist < 38.0; step++) {
        const nAhead = nodes[(npc.nodeIdx + step) % nodeCount];
        scanDist += nAhead.ds;
        if (nAhead.curvature > peakUpcomingCurv) {
          peakUpcomingCurv = nAhead.curvature;
        }
        if (Math.abs(nAhead.signedCurvature) > Math.abs(peakUpcomingSignedCurv)) {
          peakUpcomingSignedCurv = nAhead.signedCurvature;
        }
      }
      const cornerTightness = clamp((peakUpcomingCurv - 0.0020) / 0.0085, 0, 1);

      sampleRacingLineAtS(nodes, this.totalLineLen, currS + 38.0, this.ahead38SampleBuf);

      // 2. Stuck & Incident Detection -> Explicit RECOVERY State
      const absSpeed = Math.abs(ctrl.speed);
      const stuckTriggerSec = 1.2 / clamp(this.tuning.stuckRecoverySpeed, 0.3, 2.2);
      const isOffAsphaltStalled =
        Math.abs(roadLat) > (onBridge ? 6.0 : 8.5) && absSpeed < 4.5;
      if (
        !isLaunchPhase &&
        this.raceElapsed > 3.0 &&
        npc.recoveryTimer <= 0 &&
        npc.postRecoveryTimer <= 0 &&
        (absSpeed < 2.2 || isOffAsphaltStalled)
      ) {
        npc.stuckTimer += safeDt * (isOffAsphaltStalled ? 1.5 : 1.0);
        if (npc.stuckTimer >= stuckTriggerSec) {
          const fwdX = Math.sin(ctrl.yaw);
          const fwdZ = Math.cos(ctrl.yaw);
          const carRightX = -fwdZ;
          const carRightZ = fwdX;
          let blockedAhead = false;
          let blockedBehind = false;

          const checkBlock = (ox: number, oz: number) => {
            const dx = ox - ctrl.pos.x;
            const dz = oz - ctrl.pos.z;
            const carAhead = dx * fwdX + dz * fwdZ;
            const carLat = dx * carRightX + dz * carRightZ;
            if (Math.abs(carLat) < 2.6) {
              if (carAhead > 0.3 && carAhead < 6.0) blockedAhead = true;
              if (carAhead < -0.3 && carAhead > -6.0) blockedBehind = true;
            }
          };
          checkBlock(playerPos.x, playerPos.z);
          for (let j = 0; j < this.npcs.length; j++) {
            if (i !== j && this.npcs[j].runtimeEnabled) {
              checkBlock(this.npcs[j].controller.pos.x, this.npcs[j].controller.pos.z);
            }
          }

          if (Math.abs(roadLat) > 6.4) {
            const fwdRightProj = (fwdX * curr.rightX + fwdZ * curr.rightZ) * 3.5;
            const fwdLat = roadLat + fwdRightProj;
            const revLat = roadLat - fwdRightProj;
            if (Math.abs(fwdLat) > Math.abs(roadLat) + 0.25) blockedAhead = true;
            if (Math.abs(revLat) > Math.abs(roadLat) + 0.25) blockedBehind = true;
          }

          npc.stuckTimer = 0;
          npc.passOffset = null;
          npc.passLockTimer = 0;
          npc.defendOffset = 0;
          npc.defendLockTimer = 0;
          if (blockedBehind && !blockedAhead) {
            npc.postRecoveryTimer = 0.75;
          } else {
            npc.recoveryTimer = 0.85;
          }
        }
      } else {
        npc.stuckTimer = Math.max(0, npc.stuckTimer - safeDt * 2.0);
      }

      if (npc.recoveryTimer > 0) {
        npc.driveState = 'RECOVERY';
        npc.recoveryTimer = Math.max(0, npc.recoveryTimer - safeDt);
        if (npc.recoveryTimer === 0) {
          npc.postRecoveryTimer = 0.75;
        }
        const lineYaw = Math.atan2(curr.tanX, curr.tanZ);
        const offSide = Math.abs(cteLine) > 0.6 ? Math.sign(cteLine) : 0;
        const targetReverseYaw = lineYaw - offSide * 0.45;
        const revErr = wrapAngle(targetReverseYaw - ctrl.yaw);
        const reverseSteer = Math.abs(revErr) > 0.04 ? clamp(-revErr * 2.6, -1, 1) : 0;
        npc.lastInput.throttle = 0;
        npc.lastInput.brake = 0.9;
        npc.lastInput.steerInput = reverseSteer;
        npc.lastInput.handbrake = false;
        npc.lastInput.revBlip = false;
        npc.lastInput.nitro = false;
        npc.lastInput.slipstreamDraft = 0;
        ctrl.prePhysicsStep(safeDt, npc.lastInput, this.npcFlags);
        continue;
      }

      if (npc.postRecoveryTimer > 0) {
        npc.driveState = 'RECOVERY';
        npc.postRecoveryTimer = Math.max(0, npc.postRecoveryTimer - safeDt);
        sampleRacingLineAtS(nodes, this.totalLineLen, currS + 8.5, this.aimSampleBuf);
        const rejoinYaw = Math.atan2(
          this.aimSampleBuf.x - ctrl.pos.x,
          this.aimSampleBuf.z - ctrl.pos.z,
        );
        const yawErr = wrapAngle(rejoinYaw - ctrl.yaw);
        const rejoinSteer = clamp(yawErr * 2.2, -1, 1);
        npc.lastInput.throttle = 0.68;
        npc.lastInput.brake = 0;
        npc.lastInput.steerInput = rejoinSteer;
        npc.lastInput.handbrake = false;
        npc.lastInput.revBlip = false;
        npc.lastInput.nitro = false;
        npc.lastInput.slipstreamDraft = 0;
        ctrl.prePhysicsStep(safeDt, npc.lastInput, this.npcFlags);
        continue;
      }

      // 3. Tactical Multi-Car Racecraft Layer (smooth laneOffset returning to 0.0m when clear)
      npc.passLockTimer = Math.max(0, npc.passLockTimer - safeDt);
      npc.defendLockTimer = Math.max(0, npc.defendLockTimer - safeDt);

      let nearbyCount = 0;
      let inSlipstreamNow = false;
      let inPlayerSlipstreamNow = false;
      let playerSample: NearbyCarSample | null = null;
      let hasSideOverlap = false;

      const collectCar = (ox: number, oz: number, oSpeed: number, isPlayerCar: boolean) => {
        const dx = ox - ctrl.pos.x;
        const dz = oz - ctrl.pos.z;
        const ahead = dx * curr.tanX + dz * curr.tanZ;
        const relLat = dx * curr.rightX + dz * curr.rightZ;
        const obsOffsetFromLine = (ox - curr.x) * curr.rightX + (oz - curr.z) * curr.rightZ;

        if (ahead >= -26.0 && ahead <= 34.0 && nearbyCount < this.nearbyCarsBuf.length) {
          const slot = this.nearbyCarsBuf[nearbyCount++];
          slot.ahead = ahead;
          slot.relLat = relLat;
          slot.obsOffsetFromLine = obsOffsetFromLine;
          slot.speed = oSpeed;
          slot.isPlayer = isPlayerCar;
          if (isPlayerCar) {
            playerSample = slot;
          }
        }

        if (ahead >= -3.8 && ahead <= 4.0 && Math.abs(relLat) < 2.45) {
          hasSideOverlap = true;
        }

        if (!isLaunchPhase && ahead >= 3.5 && ahead <= 30.0 && Math.abs(relLat) < 2.25 && ctrl.speed > 15.0) {
          inSlipstreamNow = true;
          if (isPlayerCar) inPlayerSlipstreamNow = true;
        }
      };

      collectCar(playerPos.x, playerPos.z, playerPos.speed, true);
      for (let j = 0; j < this.npcs.length; j++) {
        if (i !== j && this.npcs[j].runtimeEnabled) {
          collectCar(
            this.npcs[j].controller.pos.x,
            this.npcs[j].controller.pos.z,
            this.npcs[j].controller.speed,
            false,
          );
        }
      }

      if (inSlipstreamNow && this.tuning.slipstreamBoostScale > 0.01) {
        npc.slipstreamTimer = 0.45;
      } else {
        npc.slipstreamTimer = Math.max(0, npc.slipstreamTimer - safeDt);
      }
      if (inPlayerSlipstreamNow && this.tuning.slipstreamBoostScale > 0.01) {
        npc.inPlayerSlipstreamTimer = 0.55;
      } else {
        npc.inPlayerSlipstreamTimer = Math.max(0, npc.inPlayerSlipstreamTimer - safeDt);
      }
      const hasSlipstream = npc.slipstreamTimer > 0 && this.tuning.slipstreamBoostScale > 0.01;
      const hasPlayerSlipstream = npc.inPlayerSlipstreamTimer > 0 && this.tuning.slipstreamBoostScale > 0.01;
      const effectiveSlipstreamScale = hasPlayerSlipstream
        ? Math.max(this.tuning.slipstreamBoostScale, 1.45)
        : this.tuning.slipstreamBoostScale;

      const minOffsetFromLine = -curr.maxSafeLane - curr.laneOffset;
      const maxOffsetFromLine = curr.maxSafeLane - curr.laneOffset;
      const cornerMargin = onBridge ? 1.0 : cornerTightness * 1.5;
      const safeMinOffset = Math.min(0, -curr.maxSafeLane + cornerMargin - curr.laneOffset);
      const safeMaxOffset = Math.max(0, curr.maxSafeLane - cornerMargin - curr.laneOffset);
      const effAggression = clamp(
        (profile?.aggression ?? npc.spec.aggression) * this.tuning.aggressionScale,
        0.05,
        1.6,
      );
      const effDefensiveness = clamp(
        (profile?.defensiveness ?? npc.spec.defensiveness) * this.tuning.defensivenessScale,
        0.0,
        1.5,
      );
      const passClearance = clamp(2.15 + 0.35 * this.tuning.overtakeGapMinScale, 2.25, 2.95);
      const passLookDist = 16.0 + clamp(effAggression, 0.3, 1.3) * 6.5;

      const isCorridorFree = (candOffset: number, minAhead: number, maxAhead: number, ignoreIdx = -1): boolean => {
        if (candOffset < safeMinOffset || candOffset > safeMaxOffset) return false;
        for (let k = 0; k < nearbyCount; k++) {
          if (k === ignoreIdx) continue;
          const other = this.nearbyCarsBuf[k];
          if (other.ahead < minAhead || other.ahead > maxAhead) continue;
          if (Math.abs(other.obsOffsetFromLine - candOffset) < 2.3) return false;
        }
        return true;
      };

      const activeLineBias = npc.passOffset ?? 0;
      let blockerIdx = -1;
      let closestBlockerAhead = 999;
      for (let k = 0; k < nearbyCount; k++) {
        const obs = this.nearbyCarsBuf[k];
        if (
          obs.ahead > 2.2 &&
          obs.ahead <= passLookDist &&
          Math.abs(obs.obsOffsetFromLine - activeLineBias) < 2.0 &&
          (ctrl.speed >= obs.speed + 0.6 || (hasSlipstream && ctrl.speed >= obs.speed - 0.5))
        ) {
          if (obs.ahead < closestBlockerAhead) {
            closestBlockerAhead = obs.ahead;
            blockerIdx = k;
          }
        }
      }

      if (npc.passLockTimer <= 0 && blockerIdx < 0 && !hasSideOverlap) {
        npc.passOffset = null;
      }

      if (
        !isLaunchPhase &&
        !onBridge &&
        blockerIdx >= 0 &&
        effAggression > 0.15 &&
        npc.passLockTimer <= 0 &&
        !hasSideOverlap &&
        peakUpcomingCurv < 0.0055
      ) {
        const blocker = this.nearbyCarsBuf[blockerIdx];
        const leftCand = blocker.obsOffsetFromLine - passClearance;
        const rightCand = blocker.obsOffsetFromLine + passClearance;
        const leftOk = isCorridorFree(leftCand, -3.5, 20.0, blockerIdx);
        const rightOk = isCorridorFree(rightCand, -3.5, 20.0, blockerIdx);

        if (leftOk || rightOk) {
          let chosenCand: number;
          if (leftOk && !rightOk) {
            chosenCand = leftCand;
          } else if (rightOk && !leftOk) {
            chosenCand = rightCand;
          } else {
            const insideSign = Math.sign(peakUpcomingSignedCurv);
            if (peakUpcomingCurv > 0.0022 && insideSign !== 0) {
              chosenCand = insideSign < 0 ? leftCand : rightCand;
            } else {
              chosenCand = Math.abs(leftCand) <= Math.abs(rightCand) ? leftCand : rightCand;
            }
          }
          npc.passOffset = clamp(chosenCand, safeMinOffset, safeMaxOffset);
          npc.passLockTimer = 1.25;
        }
      }

      let isInsideDive = false;
      const approachingBrakingZone =
        this.ahead38SampleBuf.targetSpeed < ctrl.speed - 3.0 && peakUpcomingCurv > 0.0022;
      const pCar = playerSample as NearbyCarSample | null;
      if (
        !isLaunchPhase &&
        !onBridge &&
        approachingBrakingZone &&
        pCar !== null &&
        pCar.ahead >= 0.5 &&
        pCar.ahead <= 16.0 &&
        (ctrl.speed >= pCar.speed - 2.0 || hasPlayerSlipstream) &&
        effAggression >= 0.65 &&
        peakUpcomingCurv < 0.0055
      ) {
        const insideSign = Math.sign(peakUpcomingSignedCurv);
        if (insideSign !== 0) {
          const diveCand = pCar.obsOffsetFromLine + insideSign * passClearance;
          const playerIdx = this.nearbyCarsBuf.indexOf(pCar);
          if (
            Math.abs(diveCand - pCar.obsOffsetFromLine) >= 2.2 &&
            isCorridorFree(diveCand, -3.2, 18.0, playerIdx)
          ) {
            if (npc.passOffset === null || Math.sign(npc.passOffset) === insideSign) {
              npc.passOffset = clamp(diveCand, safeMinOffset, safeMaxOffset);
              npc.passLockTimer = Math.max(npc.passLockTimer, 1.2);
              isInsideDive = true;
            }
          }
        }
      }

      const onStraightBeforeBraking =
        peakUpcomingCurv < 0.0028 &&
        this.ahead38SampleBuf.targetSpeed >= ctrl.speed - 1.5 &&
        npc.lastInput.brake <= 0.05;
      if (!onStraightBeforeBraking || npc.passOffset !== null) {
        npc.defendOffset = 0;
        npc.defendLockTimer = 0;
      } else if (
        !isLaunchPhase &&
        pCar !== null &&
        pCar.ahead <= -3.8 &&
        pCar.ahead >= -22.0 &&
        pCar.speed > ctrl.speed + 0.6 &&
        !hasSideOverlap &&
        effDefensiveness >= 0.45 &&
        npc.defendLockTimer <= 0
      ) {
        const nextInsideSign = Math.sign(this.ahead38SampleBuf.signedCurvature);
        const defendGain = clamp(effDefensiveness, 0.5, 1.15);
        const defendRaw =
          nextInsideSign !== 0
            ? nextInsideSign * 1.45 * defendGain
            : clamp(pCar.obsOffsetFromLine, -1.35, 1.35);
        npc.defendOffset = clamp(defendRaw, Math.max(safeMinOffset, -2.2), Math.min(safeMaxOffset, 2.2));
        npc.defendLockTimer = 1.5;
      } else if (npc.defendLockTimer <= 0) {
        npc.defendOffset = 0;
      }

      // Explicit Drive State assignment
      npc.driveState = isLaunchPhase
        ? 'LAUNCH'
        : npc.passOffset !== null
          ? 'OVERTAKE'
          : 'RACING';

      // Blend tactical lateral offset (returns smoothly to 0.0m = drawn racing line when clear)
      const launchMergeWeight = isLaunchPhase ? clamp(1.0 - (this.raceElapsed - 0.15) / 1.4, 0, 1) : 0;
      const preferredLane = profile?.preferredLane ?? npc.spec.preferredLane;
      const launchBias = clamp(
        (preferredLane - curr.laneOffset) * launchMergeWeight,
        minOffsetFromLine,
        maxOffsetFromLine,
      );
      const tacticalTarget = isLaunchPhase
        ? launchBias
        : npc.passOffset !== null
          ? clamp(npc.passOffset, safeMinOffset, safeMaxOffset)
          : clamp(npc.defendOffset, safeMinOffset, safeMaxOffset);

      const dampRate = isLaunchPhase ? 9.0 : tacticalTarget === 0 ? 5.8 : 7.0;
      npc.tacticalLaneOffset = clamp(
        damp(npc.tacticalLaneOffset, tacticalTarget, dampRate, safeDt),
        minOffsetFromLine,
        maxOffsetFromLine,
      );
      const desiredLatOffset = npc.tacticalLaneOffset;
      const effCte = cteLine - desiredLatOffset;

      // 4. Lateral Steering: Critically Damped Path-Following PD + dYaw/ds Curvature Feedforward + Grip-Capped Yaw
      const ffLead = clamp(1.0 + absSpeed * 0.045, 1.0, 4.5);
      sampleRacingLineAtS(nodes, this.totalLineLen, currS + ffLead - 3.0, this.ffPrevSampleBuf);
      sampleRacingLineAtS(nodes, this.totalLineLen, currS + ffLead + 3.0, this.ffNextSampleBuf);
      const pathYawPrev = Math.atan2(this.ffPrevSampleBuf.tanX, this.ffPrevSampleBuf.tanZ);
      const pathYawNext = Math.atan2(this.ffNextSampleBuf.tanX, this.ffNextSampleBuf.tanZ);
      const dYawDs = wrapAngle(pathYawNext - pathYawPrev) / 6.0;

      sampleRacingLineAtS(
        nodes,
        this.totalLineLen,
        currS + clamp(absSpeed * 0.015, 0, 1.5),
        this.aimSampleBuf,
      );
      const pathYaw = Math.atan2(this.aimSampleBuf.tanX, this.aimSampleBuf.tanZ);
      const cteApproachAngle = clamp(Math.atan2(2.4 * effCte, Math.max(8.0, absSpeed)), -0.45, 0.45);
      const desiredHeading = wrapAngle(pathYaw + cteApproachAngle);

      const cmdVel = ctrl.getCommandedVelocity();
      const velSpeed = Math.hypot(cmdVel.vx, cmdVel.vz);
      const travelYaw = velSpeed > 4.0 ? Math.atan2(cmdVel.vx, cmdVel.vz) : ctrl.yaw;
      const absSlipRad = Math.abs(ctrl.slipAngleRad);
      const slipBlend = clamp((absSlipRad - 0.03) / 0.14, 0, 0.72);
      const blendYaw = ctrl.yaw + wrapAngle(travelYaw - ctrl.yaw) * slipBlend;
      const headingErr = wrapAngle(desiredHeading - blendYaw);

      const kYaw = clamp(4.2 + 28.0 / Math.max(12.0, absSpeed), 4.2, 6.0);
      const modePeakLat = isDriftMode
        ? ctrl.spec.peakLatAccel.drift
        : isSportMode
          ? ctrl.spec.peakLatAccel.sport
          : ctrl.spec.peakLatAccel.normal;
      const safeMaxYaw = (modePeakLat * this.tuning.lateralGripScale * 0.92) / Math.max(5.0, absSpeed);
      const desYawRate = clamp(absSpeed * dYawDs + kYaw * headingErr, -safeMaxYaw, safeMaxYaw);
      const desiredSteerRad = Math.atan((desYawRate * ctrl.spec.wheelbase) / Math.max(4.5, absSpeed));

      const maxSteerRad = (isDriftMode ? 55.4 : ctrl.spec.maxSteerDeg) * DEG2RAD;
      const rawBaseSteerFactor =
        (isDriftMode ? 0.80 : isSportMode ? 0.60 : 0.55) +
        (isDriftMode ? 0.20 : isSportMode ? 0.40 : 0.45) *
          Math.exp(-absSpeed / (isDriftMode ? 40.0 : isSportMode ? 35.5 : 32.0));
      const highSpeedAuthority = clamp(0.95 + (this.tuning.steerResponseScale - 1) * 0.8, 0.4, 1.5);
      const baseSteerFactor = clamp(1.0 - (1.0 - rawBaseSteerFactor) / highSpeedAuthority, 0.22, 1.0);
      const brakeT = clamp((npc.lastInput.brake - 0.08) / 0.57, 0, 1);
      const brakeTurnAuthority =
        npc.lastInput.brake > 0.08 && ctrl.speed > 2.0
          ? (0.68 + 0.16 * (brakeT * brakeT * (3 - 2 * brakeT))) * (isDriftMode ? 1.15 : 0.75)
          : 0;
      const steerSpeedFactor = Math.max(baseSteerFactor, brakeTurnAuthority);
      const shapedTarget = clamp(desiredSteerRad / Math.max(0.05, maxSteerRad * steerSpeedFactor), -1, 1);
      const invQuadMag =
        (Math.sqrt(0.38 * 0.38 + 4 * 0.62 * Math.abs(shapedTarget)) - 0.38) / (2 * 0.62);
      const targetSteerInput = Math.sign(shapedTarget) * clamp(invQuadMag, 0, 1);
      const steerInput = isLaunchInstant
        ? targetSteerInput
        : damp(
            npc.lastInput.steerInput,
            targetSteerInput,
            (isLaunchPhase ? 24.0 : 20.0) * this.tuning.steerResponseScale,
            safeDt,
          );

      // 5. Longitudinal Speed Control (145m Exact Braking Lookahead + Personalities + Nitro)
      const baseBrakingBias = profile?.brakingBias ?? npc.spec.brakingBias;
      const npcBrakingBias = isInsideDive
        ? Math.max(baseBrakingBias, 1.14)
        : baseBrakingBias;

      const slipstreamMult = hasSlipstream ? 1.0 + 0.06 * effectiveSlipstreamScale : 1.0;
      const nemesisTopScale = 1.0 + catchupNorm * 0.05 - aheadSlowNorm * 0.14;
      const effectiveTopSpeed = clamp(
        (profile?.baseTopSpeedMs ?? npc.spec.baseTopSpeedMs) *
          this.tuning.topSpeedScale *
          (profile?.topSpeedScale ?? 1.0) *
          slipstreamMult *
          nemesisTopScale,
        28,
        160,
      );

      const npcCornerSkill = profile?.cornerSkill ?? npc.spec.cornerSkill;
      const skillPace = 1.0 + (npcCornerSkill - 1.12) * 0.35;
      const nemesisCornerMult = Math.sqrt(clamp(1.0 + catchupNorm * 0.12 - aheadSlowNorm * 0.10, 0.75, 1.25));
      const cornerGripScale = clamp(
        Math.sqrt(
          this.tuning.lateralGripScale *
            this.tuning.cornerSkillScale *
            (profile?.cornerSkillScale ?? 1.0),
        ) *
          skillPace *
          nemesisCornerMult *
          0.92,
        0.66,
        0.995,
      );

      const brLead = clamp(
        ((2.6 + absSpeed * 0.105) * clamp(this.tuning.brakeMarginScale / 0.76, 0.65, 1.65)) /
          clamp(npcBrakingBias, 0.9, 1.18),
        1.4,
        18.0,
      );
      const effDecel = clamp(
        10.8 * (this.tuning.brakeForceScale / 1.6) * (onBridge ? 0.91 : 1.0),
        5.3,
        14.5,
      );
      let plannedSpeed = curr.targetSpeed * cornerGripScale;
      for (let look = brLead; look <= 145.0; look += 5.0) {
        sampleRacingLineAtS(nodes, this.totalLineLen, currS + look, this.brakeSampleBuf);
        const vFut = this.brakeSampleBuf.targetSpeed * cornerGripScale;
        const distAvail = Math.max(0, look - brLead);
        const vAllowed = Math.sqrt(vFut * vFut + 2.0 * effDecel * distAvail);
        if (vAllowed < plannedSpeed) {
          plannedSpeed = vAllowed;
        }
      }

      let nearestTrafficAhead = 999;
      let blockingCarSpeed = effectiveTopSpeed;
      for (let k = 0; k < nearbyCount; k++) {
        const obs = this.nearbyCarsBuf[k];
        if (
          obs.ahead > 1.8 &&
          obs.ahead < 15.0 &&
          Math.abs(obs.obsOffsetFromLine - desiredLatOffset) < 2.2 &&
          obs.ahead < nearestTrafficAhead
        ) {
          nearestTrafficAhead = obs.ahead;
          blockingCarSpeed = obs.speed;
        }
      }

      const hasNitroCharge = ctrl.nitroActive ? ctrl.nitro > 0.005 : ctrl.nitro > 0.16;
      const straightAligned =
        !isLaunchPhase &&
        Math.abs(steerInput) < 0.15 &&
        peakUpcomingCurv < 0.0025 &&
        curr.targetSpeed > ctrl.speed + 2.0 &&
        ctrl.speed > 6.0 &&
        this.tuning.throttleLimit >= 0.85 &&
        !(nearestTrafficAhead < 12.0 && ctrl.speed > blockingCarSpeed + 0.5);
      const wantsNitro = hasNitroCharge && straightAligned;
      const nitroHeadroom = wantsNitro || ctrl.nitroActive ? 1.10 : 1.0;

      let goalSpeed = clamp(
        Math.min(
          effectiveTopSpeed * nitroHeadroom,
          plannedSpeed * (wantsNitro || ctrl.nitroActive ? 1.06 : 1.0) * (hasSlipstream ? 1.04 : 1.0),
        ),
        6.5,
        effectiveTopSpeed * nitroHeadroom,
      );
      if (!isLaunchPhase && nearestTrafficAhead < 15.0 && ctrl.speed > blockingCarSpeed + 0.3) {
        const gapRatio = clamp((nearestTrafficAhead - 5.5) / 9.5, 0, 1);
        const trafficCap = Math.max(7.0, blockingCarSpeed * (0.78 + 0.22 * gapRatio));
        goalSpeed = Math.min(goalSpeed, trafficCap);
      }
      if (!isLaunchPhase && Math.abs(desiredLatOffset) > 0.35 && cornerTightness > 0.15) {
        goalSpeed *= clamp(1.0 - Math.abs(desiredLatOffset) * cornerTightness * 0.08, 0.78, 1.0);
      }
      if (!isLaunchPhase && Math.abs(effCte) > 1.8 && cornerTightness > 0.25) {
        goalSpeed *= clamp(1.0 - (Math.abs(effCte) - 1.8) * 0.06, 0.80, 1.0);
      }
      const roadEdgeCap = onBridge ? 4.85 : 6.60;
      if (!isLaunchPhase && Math.abs(roadLat) > roadEdgeCap) {
        goalSpeed *= clamp(1.0 - (Math.abs(roadLat) - roadEdgeCap) * 0.10, 0.72, 0.96);
      }

      let throttle = 0;
      let brake = 0;

      if (isLaunchPhase) {
        const spinExcess = Math.max(ctrl.wheelspinSlip, Math.max(0, ctrl.slipRatio - 0.10));
        const spinTrim =
          spinExcess > 0.012 ? clamp((spinExcess - 0.012) * 4.2, 0, 0.25) : 0;
        throttle = clamp(1.0 - spinTrim, 0.75, 1.0);
        brake = 0;
      } else {
        const speedErr = goalSpeed - ctrl.speed;
        if (speedErr >= 0.35) {
          throttle = 1.0;
          brake = 0;
        } else if (speedErr >= -0.35) {
          throttle = clamp(0.60 + (speedErr + 0.35) * 0.57, 0.22, 1.0);
          brake = 0;
        } else {
          const rawBrake = clamp((-speedErr - 0.35) / 2.2, 0.12, 1.0);
          brake = damp(npc.lastInput.brake, rawBrake, 16.0, safeDt);
          throttle = 0;
        }
      }

      throttle = Math.min(throttle, this.tuning.throttleLimit);
      const nitroActiveCmd = wantsNitro && brake <= 0.05 && throttle >= 0.85;

      npc.lastInput.throttle = throttle;
      npc.lastInput.brake = brake;
      npc.lastInput.steerInput = steerInput;
      npc.lastInput.handbrake = false;
      npc.lastInput.revBlip = false;
      npc.lastInput.nitro = nitroActiveCmd;
      npc.lastInput.slipstreamDraft = hasSlipstream ? clamp(effectiveSlipstreamScale, 0, 1.65) : 0;
      ctrl.prePhysicsStep(safeDt, npc.lastInput, this.npcFlags);
    }
  }

  public computePlayerAutopilotInput(
    dt: number,
    playerCtrl: ChallengerMechanicsController,
    outInput: CarInputState,
    flags: CarControlFlags,
    initialSteer?: number,
  ): void {
    const safeDt = Math.min(Math.max(dt, 1 / 240), 0.05);
    const nodes = this.racingNodes;
    const nodeCount = nodes.length;
    if (nodeCount === 0) {
      outInput.throttle = 0;
      outInput.brake = 0.5;
      outInput.steerInput = 0;
      outInput.handbrake = false;
      outInput.revBlip = false;
      outInput.nitro = false;
      outInput.slipstreamDraft = 0;
      return;
    }

    if (this.playerAutopilotElapsed === 0) {
      this.playerAutopilotSteer = clamp(initialSteer ?? outInput.steerInput, -1, 1);
      this.playerAutopilotBrake = clamp(outInput.brake, 0, 1);
      this.playerAutopilotNodeIdx = findNearestRacingNodeIdx(
        nodes,
        playerCtrl.pos.x,
        playerCtrl.pos.z,
        this.playerAutopilotNodeIdx,
      );
      const initNode = nodes[this.playerAutopilotNodeIdx];
      const initAlong =
        (playerCtrl.pos.x - initNode.x) * initNode.tanX +
        (playerCtrl.pos.z - initNode.z) * initNode.tanZ;
      const initS =
        (((initNode.s + initAlong) % this.totalLineLen) + this.totalLineLen) % this.totalLineLen;
      sampleRacingLineAtS(nodes, this.totalLineLen, initS, this.currSampleBuf);
      this.playerAutopilotTacticalOffset = clamp(
        (playerCtrl.pos.x - this.currSampleBuf.x) * this.currSampleBuf.rightX +
          (playerCtrl.pos.z - this.currSampleBuf.z) * this.currSampleBuf.rightZ,
        -6.0,
        6.0,
      );
    }
    this.playerAutopilotElapsed += safeDt;

    this.playerAutopilotNodeIdx = findNearestRacingNodeIdx(
      nodes,
      playerCtrl.pos.x,
      playerCtrl.pos.z,
      this.playerAutopilotNodeIdx,
    );
    const nearestNode = nodes[this.playerAutopilotNodeIdx];
    const alongNode =
      (playerCtrl.pos.x - nearestNode.x) * nearestNode.tanX +
      (playerCtrl.pos.z - nearestNode.z) * nearestNode.tanZ;
    const currS =
      (((nearestNode.s + alongNode) % this.totalLineLen) + this.totalLineLen) % this.totalLineLen;
    sampleRacingLineAtS(nodes, this.totalLineLen, currS, this.currSampleBuf);
    const curr = this.currSampleBuf;

    const cteLine = (playerCtrl.pos.x - curr.x) * curr.rightX + (playerCtrl.pos.z - curr.z) * curr.rightZ;
    const roadLat = curr.laneOffset + cteLine;
    const onBridge = isBridgeCorridor(playerCtrl.pos.x, playerCtrl.pos.z);

    const inPitZone = Math.abs(playerCtrl.pos.x) < 35 && playerCtrl.pos.z > -62 && playerCtrl.pos.z < 68;
    const maxBarrierLat = inPitZone ? 38.0 : onBridge ? 11.0 : 16.8;
    if (Math.abs(roadLat) > maxBarrierLat) {
      const lineYaw = Math.atan2(curr.tanX, curr.tanZ);
      const yDiff = wrapAngle(lineYaw - playerCtrl.yaw);
      playerCtrl.syncExternalPose(curr.x, curr.z, playerCtrl.yaw + yDiff * 0.75, 0.8);
    }

    let peakUpcomingCurv = curr.curvature;
    let peakUpcomingSignedCurv = curr.signedCurvature;
    let scanDist = 0;
    for (let step = 1; step < 32 && scanDist < 38.0; step++) {
      const nAhead = nodes[(this.playerAutopilotNodeIdx + step) % nodeCount];
      scanDist += nAhead.ds;
      if (nAhead.curvature > peakUpcomingCurv) {
        peakUpcomingCurv = nAhead.curvature;
      }
      if (Math.abs(nAhead.signedCurvature) > Math.abs(peakUpcomingSignedCurv)) {
        peakUpcomingSignedCurv = nAhead.signedCurvature;
      }
    }
    const cornerTightness = clamp((peakUpcomingCurv - 0.002) / 0.0085, 0, 1);
    sampleRacingLineAtS(nodes, this.totalLineLen, currS + 38.0, this.ahead38SampleBuf);

    // Stuck & Off-Road Recovery
    const absSpeed = Math.abs(playerCtrl.speed);
    const isOffAsphaltStalled = Math.abs(roadLat) > (onBridge ? 6.0 : 8.5) && absSpeed < 4.5;
    if (
      this.playerAutopilotElapsed > 0.6 &&
      this.playerAutopilotRecoveryTimer <= 0 &&
      this.playerAutopilotPostRecoveryTimer <= 0 &&
      (absSpeed < 2.2 || isOffAsphaltStalled)
    ) {
      this.playerAutopilotStuckTimer += safeDt * (isOffAsphaltStalled ? 1.5 : 1.0);
      if (this.playerAutopilotStuckTimer >= 1.1) {
        const fwdX = Math.sin(playerCtrl.yaw);
        const fwdZ = Math.cos(playerCtrl.yaw);
        const carRightX = -fwdZ;
        const carRightZ = fwdX;
        let blockedAhead = false;
        let blockedBehind = false;

        for (let j = 0; j < this.npcs.length; j++) {
          if (!this.npcs[j].runtimeEnabled) continue;
          const ox = this.npcs[j].controller.pos.x;
          const oz = this.npcs[j].controller.pos.z;
          const dx = ox - playerCtrl.pos.x;
          const dz = oz - playerCtrl.pos.z;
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

        this.playerAutopilotStuckTimer = 0;
        this.playerAutopilotPassOffset = null;
        this.playerAutopilotPassLock = 0;
        if (blockedBehind && !blockedAhead) {
          this.playerAutopilotPostRecoveryTimer = 0.75;
        } else {
          this.playerAutopilotRecoveryTimer = 0.85;
        }
      }
    } else {
      this.playerAutopilotStuckTimer = Math.max(0, this.playerAutopilotStuckTimer - safeDt * 2.0);
    }

    if (this.playerAutopilotRecoveryTimer > 0) {
      this.playerAutopilotRecoveryTimer = Math.max(0, this.playerAutopilotRecoveryTimer - safeDt);
      if (this.playerAutopilotRecoveryTimer === 0) {
        this.playerAutopilotPostRecoveryTimer = 0.75;
      }
      const lineYaw = Math.atan2(curr.tanX, curr.tanZ);
      const offSide = Math.abs(cteLine) > 0.6 ? Math.sign(cteLine) : 0;
      const targetReverseYaw = lineYaw - offSide * 0.45;
      const revErr = wrapAngle(targetReverseYaw - playerCtrl.yaw);
      const reverseSteer = Math.abs(revErr) > 0.04 ? clamp(-revErr * 2.6, -1, 1) : 0;
      this.playerAutopilotSteer = reverseSteer;
      this.playerAutopilotBrake = 0.9;
      outInput.throttle = 0;
      outInput.brake = 0.9;
      outInput.steerInput = reverseSteer;
      outInput.handbrake = false;
      outInput.revBlip = false;
      outInput.nitro = false;
      outInput.slipstreamDraft = 0;
      return;
    }

    if (this.playerAutopilotPostRecoveryTimer > 0) {
      this.playerAutopilotPostRecoveryTimer = Math.max(
        0,
        this.playerAutopilotPostRecoveryTimer - safeDt,
      );
      sampleRacingLineAtS(nodes, this.totalLineLen, currS + 8.5, this.aimSampleBuf);
      const rejoinYaw = Math.atan2(
        this.aimSampleBuf.x - playerCtrl.pos.x,
        this.aimSampleBuf.z - playerCtrl.pos.z,
      );
      const yawErr = wrapAngle(rejoinYaw - playerCtrl.yaw);
      const rejoinSteer = clamp(yawErr * 2.2, -1, 1);
      this.playerAutopilotSteer = rejoinSteer;
      this.playerAutopilotBrake = 0;
      outInput.throttle = 0.68;
      outInput.brake = 0;
      outInput.steerInput = rejoinSteer;
      outInput.handbrake = false;
      outInput.revBlip = false;
      outInput.nitro = false;
      outInput.slipstreamDraft = 0;
      return;
    }

    // Collect NPC traffic for clean avoidance & passing
    this.playerAutopilotPassLock = Math.max(0, this.playerAutopilotPassLock - safeDt);
    let nearbyCount = 0;
    let hasSideOverlap = false;
    for (let j = 0; j < this.npcs.length; j++) {
      if (!this.npcs[j].runtimeEnabled) continue;
      const oc = this.npcs[j].controller;
      const dx = oc.pos.x - playerCtrl.pos.x;
      const dz = oc.pos.z - playerCtrl.pos.z;
      const ahead = dx * curr.tanX + dz * curr.tanZ;
      const relLat = dx * curr.rightX + dz * curr.rightZ;
      const obsOffsetFromLine = (oc.pos.x - curr.x) * curr.rightX + (oc.pos.z - curr.z) * curr.rightZ;
      if (ahead >= -26.0 && ahead <= 34.0 && nearbyCount < this.nearbyCarsBuf.length) {
        const slot = this.nearbyCarsBuf[nearbyCount++];
        slot.ahead = ahead;
        slot.relLat = relLat;
        slot.obsOffsetFromLine = obsOffsetFromLine;
        slot.speed = oc.speed;
        slot.isPlayer = false;
      }
      if (ahead >= -3.8 && ahead <= 4.0 && Math.abs(relLat) < 2.45) {
        hasSideOverlap = true;
      }
    }

    const minOffsetFromLine = -curr.maxSafeLane - curr.laneOffset;
    const maxOffsetFromLine = curr.maxSafeLane - curr.laneOffset;
    const cornerMargin = onBridge ? 1.0 : cornerTightness * 1.5;
    const safeMinOffset = Math.min(0, -curr.maxSafeLane + cornerMargin - curr.laneOffset);
    const safeMaxOffset = Math.max(0, curr.maxSafeLane - cornerMargin - curr.laneOffset);
    const passClearance = 2.45;

    const activeLineBias = this.playerAutopilotPassOffset ?? 0;
    let blockerIdx = -1;
    let closestBlockerAhead = 999;
    for (let k = 0; k < nearbyCount; k++) {
      const obs = this.nearbyCarsBuf[k];
      if (
        obs.ahead > 2.2 &&
        obs.ahead <= 21.0 &&
        Math.abs(obs.obsOffsetFromLine - activeLineBias) < 2.0 &&
        playerCtrl.speed >= obs.speed + 0.5
      ) {
        if (obs.ahead < closestBlockerAhead) {
          closestBlockerAhead = obs.ahead;
          blockerIdx = k;
        }
      }
    }
    if (this.playerAutopilotPassLock <= 0 && blockerIdx < 0 && !hasSideOverlap) {
      this.playerAutopilotPassOffset = null;
    }

    const isCorridorFree = (candOffset: number, minAhead: number, maxAhead: number, ignoreIdx: number): boolean => {
      if (candOffset < safeMinOffset || candOffset > safeMaxOffset) return false;
      for (let k = 0; k < nearbyCount; k++) {
        if (k === ignoreIdx) continue;
        const other = this.nearbyCarsBuf[k];
        if (other.ahead < minAhead || other.ahead > maxAhead) continue;
        if (Math.abs(other.obsOffsetFromLine - candOffset) < 2.3) return false;
      }
      return true;
    };

    if (
      !onBridge &&
      blockerIdx >= 0 &&
      this.playerAutopilotPassLock <= 0 &&
      !hasSideOverlap &&
      peakUpcomingCurv < 0.0055
    ) {
      const blocker = this.nearbyCarsBuf[blockerIdx];
      const leftCand = blocker.obsOffsetFromLine - passClearance;
      const rightCand = blocker.obsOffsetFromLine + passClearance;
      const leftOk = isCorridorFree(leftCand, -3.5, 20.0, blockerIdx);
      const rightOk = isCorridorFree(rightCand, -3.5, 20.0, blockerIdx);
      if (leftOk || rightOk) {
        const chosenCand =
          leftOk && !rightOk
            ? leftCand
            : rightOk && !leftOk
              ? rightCand
              : Math.abs(leftCand) <= Math.abs(rightCand)
                ? leftCand
                : rightCand;
        this.playerAutopilotPassOffset = clamp(chosenCand, safeMinOffset, safeMaxOffset);
        this.playerAutopilotPassLock = 1.25;
      }
    }

    const tacticalTarget =
      this.playerAutopilotPassOffset !== null
        ? clamp(this.playerAutopilotPassOffset, safeMinOffset, safeMaxOffset)
        : 0;
    const dampRate = tacticalTarget === 0 ? 5.8 : 7.0;
    this.playerAutopilotTacticalOffset = clamp(
      damp(this.playerAutopilotTacticalOffset, tacticalTarget, dampRate, safeDt),
      minOffsetFromLine,
      maxOffsetFromLine,
    );
    const desiredLatOffset = this.playerAutopilotTacticalOffset;
    const effCte = cteLine - desiredLatOffset;

    // Lateral Steering: Path-Following PD + Curvature Feedforward
    const ffLead = clamp(1.0 + absSpeed * 0.045, 1.0, 4.5);
    sampleRacingLineAtS(nodes, this.totalLineLen, currS + ffLead - 3.0, this.ffPrevSampleBuf);
    sampleRacingLineAtS(nodes, this.totalLineLen, currS + ffLead + 3.0, this.ffNextSampleBuf);
    const pathYawPrev = Math.atan2(this.ffPrevSampleBuf.tanX, this.ffPrevSampleBuf.tanZ);
    const pathYawNext = Math.atan2(this.ffNextSampleBuf.tanX, this.ffNextSampleBuf.tanZ);
    const dYawDs = wrapAngle(pathYawNext - pathYawPrev) / 6.0;

    sampleRacingLineAtS(
      nodes,
      this.totalLineLen,
      currS + clamp(absSpeed * 0.015, 0, 1.5),
      this.aimSampleBuf,
    );
    const pathYaw = Math.atan2(this.aimSampleBuf.tanX, this.aimSampleBuf.tanZ);
    const cteApproachAngle = clamp(Math.atan2(2.4 * effCte, Math.max(8.0, absSpeed)), -0.45, 0.45);
    const desiredHeading = wrapAngle(pathYaw + cteApproachAngle);

    const cmdVel = playerCtrl.getCommandedVelocity();
    const velSpeed = Math.hypot(cmdVel.vx, cmdVel.vz);
    const travelYaw = velSpeed > 4.0 ? Math.atan2(cmdVel.vx, cmdVel.vz) : playerCtrl.yaw;
    const absSlipRad = Math.abs(playerCtrl.slipAngleRad);
    const slipBlend = clamp((absSlipRad - 0.03) / 0.14, 0, 0.72);
    const blendYaw = playerCtrl.yaw + wrapAngle(travelYaw - playerCtrl.yaw) * slipBlend;
    const headingErr = wrapAngle(desiredHeading - blendYaw);

    const tune = playerCtrl.getHandlingTuning();
    const isDriftMode = flags.driveMode === 'drift';
    const isSportMode = flags.driveMode === 'sport';
    const kYaw = clamp(4.2 + 28.0 / Math.max(12.0, absSpeed), 4.2, 6.0);
    const modePeakLat = isDriftMode
      ? playerCtrl.spec.peakLatAccel.drift
      : isSportMode
        ? playerCtrl.spec.peakLatAccel.sport
        : playerCtrl.spec.peakLatAccel.normal;
    const safeMaxYaw = (modePeakLat * tune.lateralGripScale * 0.90) / Math.max(5.0, absSpeed);
    const desYawRate = clamp(absSpeed * dYawDs + kYaw * headingErr, -safeMaxYaw, safeMaxYaw);
    const desiredSteerRad = Math.atan((desYawRate * playerCtrl.spec.wheelbase) / Math.max(4.5, absSpeed));

    const baseMaxSteerDeg = (isDriftMode ? 55.4 : playerCtrl.spec.maxSteerDeg) * tune.steerAngleScale;
    const maxSteerRad = baseMaxSteerDeg * DEG2RAD;
    const rawBaseSteerFactor =
      (isDriftMode ? 0.8 : isSportMode ? 0.6 : 0.55) +
      (isDriftMode ? 0.2 : isSportMode ? 0.4 : 0.45) *
        Math.exp(-absSpeed / (isDriftMode ? 40.0 : isSportMode ? 35.5 : 32.0));
    const baseSteerFactor = clamp(
      1.0 - (1.0 - rawBaseSteerFactor) / clamp(tune.highSpeedSteerAuthority, 0.4, 1.5),
      0.22,
      1.0,
    );
    const brakeT = clamp((this.playerAutopilotBrake - 0.08) / 0.57, 0, 1);
    const brakeTurnAuthority =
      this.playerAutopilotBrake > 0.08 && playerCtrl.speed > 2.0
        ? (0.68 + 0.16 * (brakeT * brakeT * (3 - 2 * brakeT))) * (isDriftMode ? 1.15 : 0.75)
        : 0;
    const steerSpeedFactor = Math.max(baseSteerFactor, brakeTurnAuthority);
    const shapedTarget = clamp(desiredSteerRad / Math.max(0.05, maxSteerRad * steerSpeedFactor), -1, 1);
    const lin = clamp(tune.steerLinearity, 0.15, 0.95);
    const quad = 1.0 - lin;
    const invQuadMag =
      quad > 0.001
        ? (Math.sqrt(lin * lin + 4 * quad * Math.abs(shapedTarget)) - lin) / (2 * quad)
        : Math.abs(shapedTarget);
    const targetSteerInput = Math.sign(shapedTarget) * clamp(invQuadMag, 0, 1);
    const steerInput = damp(
      this.playerAutopilotSteer,
      targetSteerInput,
      20.0 * clamp(tune.steerSpeedScale, 0.5, 1.8),
      safeDt,
    );
    this.playerAutopilotSteer = steerInput;

    // Longitudinal Speed Control (145m Braking Lookahead)
    const specTopSpeed =
      playerCtrl.spec.gearMaxSpeeds[playerCtrl.spec.gearMaxSpeeds.length - 1] ?? 64.5;
    const effectiveTopSpeed = clamp(specTopSpeed * tune.topSpeedScale * 0.92, 24, 140);
    const cornerGripScale = clamp(Math.sqrt(tune.lateralGripScale) * 0.9, 0.64, 0.98);
    const brLead = clamp(2.8 + absSpeed * 0.11, 1.6, 18.0);
    const effDecel = clamp(10.0 * tune.brakeForceScale * (onBridge ? 0.91 : 1.0), 5.3, 14.5);

    let plannedSpeed = curr.targetSpeed * cornerGripScale;
    for (let look = brLead; look <= 145.0; look += 5.0) {
      sampleRacingLineAtS(nodes, this.totalLineLen, currS + look, this.brakeSampleBuf);
      const vFut = this.brakeSampleBuf.targetSpeed * cornerGripScale;
      const distAvail = Math.max(0, look - brLead);
      const vAllowed = Math.sqrt(vFut * vFut + 2.0 * effDecel * distAvail);
      if (vAllowed < plannedSpeed) {
        plannedSpeed = vAllowed;
      }
    }

    let nearestTrafficAhead = 999;
    let blockingCarSpeed = effectiveTopSpeed;
    for (let k = 0; k < nearbyCount; k++) {
      const obs = this.nearbyCarsBuf[k];
      if (
        obs.ahead > 1.8 &&
        obs.ahead < 15.0 &&
        Math.abs(obs.obsOffsetFromLine - desiredLatOffset) < 2.2 &&
        obs.ahead < nearestTrafficAhead
      ) {
        nearestTrafficAhead = obs.ahead;
        blockingCarSpeed = obs.speed;
      }
    }

    let goalSpeed = clamp(Math.min(effectiveTopSpeed, plannedSpeed), 6.5, effectiveTopSpeed);
    if (nearestTrafficAhead < 15.0 && playerCtrl.speed > blockingCarSpeed + 0.3) {
      const gapRatio = clamp((nearestTrafficAhead - 5.5) / 9.5, 0, 1);
      const trafficCap = Math.max(7.0, blockingCarSpeed * (0.78 + 0.22 * gapRatio));
      goalSpeed = Math.min(goalSpeed, trafficCap);
    }
    if (Math.abs(desiredLatOffset) > 0.35 && cornerTightness > 0.15) {
      goalSpeed *= clamp(1.0 - Math.abs(desiredLatOffset) * cornerTightness * 0.08, 0.78, 1.0);
    }
    if (Math.abs(effCte) > 1.8 && cornerTightness > 0.25) {
      goalSpeed *= clamp(1.0 - (Math.abs(effCte) - 1.8) * 0.06, 0.8, 1.0);
    }
    const roadEdgeCap = onBridge ? 4.85 : 6.6;
    if (Math.abs(roadLat) > roadEdgeCap) {
      goalSpeed *= clamp(1.0 - (Math.abs(roadLat) - roadEdgeCap) * 0.1, 0.72, 0.96);
    }

    let throttle = 0;
    let brake = 0;
    const speedErr = goalSpeed - playerCtrl.speed;
    if (speedErr >= 0.35) {
      throttle = 0.92;
      brake = 0;
    } else if (speedErr >= -0.35) {
      throttle = clamp(0.55 + (speedErr + 0.35) * 0.52, 0.2, 0.92);
      brake = 0;
    } else {
      const rawBrake = clamp((-speedErr - 0.35) / 2.2, 0.12, 1.0);
      brake = damp(this.playerAutopilotBrake, rawBrake, 16.0, safeDt);
      throttle = 0;
    }

    this.playerAutopilotBrake = brake;
    outInput.throttle = throttle;
    outInput.brake = brake;
    outInput.steerInput = steerInput;
    outInput.handbrake = false;
    outInput.revBlip = false;
    outInput.nitro = false;
    outInput.slipstreamDraft = 0;
  }

  public postPhysicsSync(dt: number) {
    const safeDt = Math.min(dt, 0.05);
    const n = TRACK_WAYPOINTS.length;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc.runtimeEnabled) continue;
      const ctrl = npc.controller;
      const telemetry = ctrl.postPhysicsSync(safeDt, npc.lastInput, this.npcFlags, this.isSoftwareGl, true);
      npc.lastRpm = telemetry.rpm;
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
      npc.prevThrottle = npc.lastInput.throttle;
      npc.lastGear = telemetry.gear;

      const groundDeltaY =
        driveSurfaceHeightAtToRef(ctrl.pos.x, ctrl.pos.z, _npcGroundSample).y - ctrl.rig.root.position.y;
      npc.blobShadow.position.y = Math.max(-0.08, groundDeltaY + 0.02);

      npc.trackIdx = findNearestWaypointIdx(ctrl.pos.x, ctrl.pos.z, npc.trackIdx);
      npc.nodeIdx = findNearestRacingNodeIdx(this.racingNodes, ctrl.pos.x, ctrl.pos.z, npc.nodeIdx);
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

  public getExhaustSources(): ExhaustVehicleSource[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const ctrl = n.controller;
      const absSpd = Math.abs(ctrl.speed);
      const slipRatio = absSpd > 2.5 ? ctrl.slipRatio : 0;
      const driftFactor =
        slipRatio > 0.25 ? clamp((slipRatio - 0.25) / 0.65, 0.15, 1) : 0;
      const rpmNorm = clamp((n.lastRpm - 750) / 5750, 0.05, 1.0);
      let entry = this.exhaustSourcesBuf[outIdx];
      if (!entry) {
        entry = {
          id: `npc_${n.spec.id}`,
          bodyShell: ctrl.rig.bodyShell,
          root: ctrl.rig.root,
          speed: ctrl.speed,
          rpmNorm,
          throttle: n.lastInput.throttle,
          driftFactor,
          slipRatio,
          wheelspinSlip: ctrl.wheelspinSlip,
          heatBurst: n.heatBurst,
          isPlayer: false,
          exhaustTipOffsets: ctrl.spec.exhaustTips,
          rearTireOffsets: ctrl.spec.rearTireSmokeOffsets,
        };
        this.exhaustSourcesBuf[outIdx] = entry;
      } else {
        entry.id = `npc_${n.spec.id}`;
        entry.bodyShell = ctrl.rig.bodyShell;
        entry.root = ctrl.rig.root;
        entry.speed = ctrl.speed;
        entry.rpmNorm = rpmNorm;
        entry.throttle = n.lastInput.throttle;
        entry.driftFactor = driftFactor;
        entry.slipRatio = slipRatio;
        entry.wheelspinSlip = ctrl.wheelspinSlip;
        entry.heatBurst = n.heatBurst;
        entry.exhaustTipOffsets = ctrl.spec.exhaustTips;
        entry.rearTireOffsets = ctrl.spec.rearTireSmokeOffsets;
      }
      outIdx++;
    }
    this.exhaustSourcesBuf.length = outIdx;
    return this.exhaustSourcesBuf;
  }

  public getSkidSources(): SkidVehicleSource[] {
    let outIdx = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (!n.runtimeEnabled) continue;
      const ctrl = n.controller;
      let entry = this.skidSourcesBuf[outIdx];
      if (!entry) {
        entry = {
          id: `npc_${n.spec.id}`,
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
        entry.id = `npc_${n.spec.id}`;
        entry.root = ctrl.rig.root;
        entry.speed = ctrl.speed;
        entry.slipRatio = ctrl.slipRatio;
        entry.brake = n.lastInput.brake;
        entry.handbrake = n.lastInput.handbrake;
        entry.tireWidth = ctrl.spec.rearHalfTireW * 2;
        entry.rearTireOffsets = ctrl.spec.rearTireSmokeOffsets;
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
    const npc = this.npcs.find((n) => n.spec.id === npcId && n.runtimeEnabled);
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
    this.racingLineMesh?.dispose();
    this.racingLineMesh = null;
    this.racingLineMat?.dispose();
    this.racingLineMat = null;
    this.racingLineTex?.dispose();
    this.racingLineTex = null;
    for (const npc of this.npcs) {
      npc.blobShadow.dispose();
      npc.controller.dispose();
    }
    this.npcs = [];
    this.exhaustSourcesBuf = [];
    this.skidSourcesBuf = [];
    this.sparkEventsBuf = [];
    this.destructibleCollidersBuf = [];
    this.telemetryDotsBuf = [];
    this.audioSourcesBuf = [];
  }
}
