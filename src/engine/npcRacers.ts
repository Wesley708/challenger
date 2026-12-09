import {
  AbstractMesh,
  AssetContainer,
  Color3,
  Mesh,
  PBRMaterial,
  Quaternion,
  Scene,
  ShadowGenerator,
  TransformNode,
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
  findNearestWaypointIdx,
  FINISH_T,
  getCircuitLength,
  getTrackProgressFromXZ,
  isBridgeCorridor,
  TRACK_WAYPOINTS,
} from './mapLayout';
import { aplicarEstiloLowPoly, criarSombraContato } from './worldMap';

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

interface NpcSpec {
  id: number;
  name: string;
  cssHex: string;
  startX: number;
  startZ: number;
  baseTopSpeedMs: number;
  cornerSkill: number;
  preferredLane: number;
  aggression: number; // 0.6 .. 1.0
  brakingBias: number; // 0.94 .. 1.06 (>1 freia mais tarde e mergulha por dentro; <1 prioriza saída)
  defensiveness: number; // 0.3 .. 0.9
  consistency: number; // 0.88 .. 0.98
}

const NPC_SPECS: NpcSpec[] = [
  {
    id: 1,
    name: 'Vortex #17',
    cssHex: '#f97316',
    startX: -3.0,
    startZ: 14.5,
    baseTopSpeedMs: 75.8,
    cornerSkill: 1.18,
    preferredLane: 2.1, // +right = -X side (matches startX -3.0, zero crossing!)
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
    baseTopSpeedMs: 75.2,
    cornerSkill: 1.16,
    preferredLane: -2.1, // -right = +X side (matches startX +3.0, zero crossing!)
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
    baseTopSpeedMs: 74.5,
    cornerSkill: 1.14,
    preferredLane: 1.9, // +right = -X side (matches startX -3.0, zero crossing!)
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
    baseTopSpeedMs: 73.8,
    cornerSkill: 1.12,
    preferredLane: -1.9, // -right = +X side (matches startX +3.0, zero crossing!)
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
  driftTendencyScale: 0.25,
  brakeForceScale: 1.0,
  brakeMarginScale: 0.76,
  steerResponseScale: 1.0,
  racingLineAdherence: 1.25,
  tractionControlAssist: 1.35,
  aggressionScale: 1.0,
  defensivenessScale: 1.0,
  overtakeGapMinScale: 1.0,
  avoidanceStrength: 1.0,
  errorRateScale: 0.12,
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
      baseTopSpeedMs: clampNpcNum(srcNpc?.baseTopSpeedMs, def.baseTopSpeedMs, 42, 110),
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
  gearMaxSpeeds: CAR_SPECS.challenger.gearMaxSpeeds.map((v) => Number((v * 1.12).toFixed(2))),
  gearTorque: CAR_SPECS.challenger.gearTorque.map((v) => Number((v * 1.24).toFixed(2))),
  peakLatAccel: { normal: 22.0, sport: 26.2, drift: 20.8 },
  steerRespBoost: 1.18,
};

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

interface NpcCarInstance {
  spec: NpcSpec;
  controller: ChallengerMechanicsController;
  paintMat: PBRMaterial | null;
  blobShadow: Mesh;
  shadowCasters: AbstractMesh[];
  inShadowRange: boolean;
  runtimeEnabled: boolean;
  prevX: number;
  prevZ: number;
  trackIdx: number;
  laneOffset: number;
  smoothLane: number;
  apexBias: number;
  avoidOffset: number;
  avoidLockTimer: number;
  lockedPassLane: number | null;
  defendLockTimer: number;
  defendBlend: number;
  defendTargetLane: number;
  brakeErrorCooldown: number;
  brakeErrorTimer: number;
  brakeErrorSeverity: number;
  brakeErrorExitDir: number;
  wideExitOffset: number;
  slipstreamTimer: number;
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
  stuckTimer: number;
  reverseTimer: number;
  postReverseTimer: number;
}

interface RacingLineTable {
  lanes: Float64Array;
  curvs: Float64Array;
  signedCurvs: Float64Array;
}

let cachedRacingLine: RacingLineTable | null = null;

function getOptimalRacingLine(totalLen: number): RacingLineTable {
  if (cachedRacingLine) return cachedRacingLine;

  const n = TRACK_WAYPOINTS.length;
  const segLen = totalLen / n;
  const wx = new Float64Array(n);
  const wz = new Float64Array(n);
  const rx = new Float64Array(n);
  const rz = new Float64Array(n);
  const lanes = new Float64Array(n);
  const maxLane = new Float64Array(n);
  const signedCurvs = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const w = TRACK_WAYPOINTS[i];
    wx[i] = w.x;
    wz[i] = w.z;
    rx[i] = w.rightX;
    rz[i] = w.rightZ;
    maxLane[i] = isBridgeCorridor(w.x, w.z) ? 4.6 : 5.5;

    const p4 = TRACK_WAYPOINTS[(i - 4 + n) % n];
    const n4 = TRACK_WAYPOINTS[(i + 4) % n];
    signedCurvs[i] =
      ((n4.tanX - p4.tanX) * w.rightX + (n4.tanZ - p4.tanZ) * w.rightZ) / (8 * segLen);
  }

  // Solve smooth multi-scale Outside-Inside-Outside racing line with zero checkerboard ripple
  const curvAt = (idx: number, step: number): number => {
    const im = (idx - step + n) % n;
    const ip = (idx + step) % n;
    const xm = wx[im] + rx[im] * lanes[im];
    const zm = wz[im] + rz[im] * lanes[im];
    const xi = wx[idx] + rx[idx] * lanes[idx];
    const zi = wz[idx] + rz[idx] * lanes[idx];
    const xp = wx[ip] + rx[ip] * lanes[ip];
    const zp = wz[ip] + rz[ip] * lanes[ip];
    const d1x = xi - xm;
    const d1z = zi - zm;
    const d2x = xp - xi;
    const d2z = zp - zi;
    const l1 = Math.hypot(d1x, d1z) + 1e-6;
    const l2 = Math.hypot(d2x, d2z) + 1e-6;
    const theta = Math.atan2(d1x * d2z - d1z * d2x, d1x * d2x + d1z * d2z);
    return theta / ((l1 + l2) * 0.5);
  };

  const evalLocalCost = (i: number, testLane: number): number => {
    lanes[i] = testLane;
    const im2 = (i - 2 + n) % n;
    const ip2 = (i + 2) % n;
    const im5 = (i - 5 + n) % n;
    const ip5 = (i + 5) % n;

    const k2m = curvAt(im2, 2);
    const k2i = curvAt(i, 2);
    const k2p = curvAt(ip2, 2);
    const k5m = curvAt(im5, 5);
    const k5i = curvAt(i, 5);
    const k5p = curvAt(ip5, 5);

    const curvCost =
      (k2m * k2m + k2i * k2i + k2p * k2p) * 4.5e4 +
      (k5m * k5m + k5i * k5i + k5p * k5p) * 8.5e4;

    const im1 = (i - 1 + n) % n;
    const ip1 = (i + 1) % n;
    const d2m = lanes[im2] - 2 * lanes[im1] + testLane;
    const d2i = lanes[im1] - 2 * testLane + lanes[ip1];
    const d2p = testLane - 2 * lanes[ip1] + lanes[ip2];
    const smoothCost = (d2m * d2m + d2i * d2i + d2p * d2p) * 22.0;

    return curvCost + smoothCost + testLane * testLane * 0.0014;
  };

  for (let iter = 0; iter < 300; iter++) {
    for (let i = 0; i < n; i++) {
      const l0 = lanes[i];
      const eps = 0.045;
      const cP = evalLocalCost(i, l0 + eps);
      const cM = evalLocalCost(i, l0 - eps);
      const g = (cP - cM) / (2 * eps);
      lanes[i] = clamp(l0 - g * 0.015, -maxLane[i], maxLane[i]);
    }
  }

  const smoothBuf = new Float64Array(n);
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < n; i++) {
      smoothBuf[i] = clamp(
        0.25 * lanes[(i - 1 + n) % n] + 0.5 * lanes[i] + 0.25 * lanes[(i + 1) % n],
        -maxLane[i],
        maxLane[i],
      );
    }
    lanes.set(smoothBuf);
  }

  const px = new Float64Array(n);
  const pz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = wx[i] + rx[i] * lanes[i];
    pz[i] = wz[i] + rz[i] * lanes[i];
  }

  const curvs = new Float64Array(n);
  const spanCurvArr = (ax: Float64Array, az: Float64Array, idx: number, step: number): number => {
    const i0 = (idx - step + n) % n;
    const i2 = (idx + step) % n;
    const v1x = ax[idx] - ax[i0];
    const v1z = az[idx] - az[i0];
    const v2x = ax[i2] - ax[idx];
    const v2z = az[i2] - az[idx];
    const l1 = Math.hypot(v1x, v1z) + 1e-6;
    const l2 = Math.hypot(v2x, v2z) + 1e-6;
    const dot = clamp((v1x * v2x + v1z * v2z) / (l1 * l2), -1, 1);
    return Math.acos(dot) / ((l1 + l2) * 0.5);
  };

  for (let i = 0; i < n; i++) {
    curvs[i] = Math.max(
      spanCurvArr(px, pz, i, 5),
      spanCurvArr(px, pz, i, 3) * 0.96,
      spanCurvArr(px, pz, i, 2) * 0.86,
      spanCurvArr(wx, wz, i, 2) * 0.62,
    );
  }

  // Smooth braking curvature profile so NPCs never twitch on single-waypoint bumps
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      smoothBuf[i] = 0.2 * curvs[(i - 1 + n) % n] + 0.6 * curvs[i] + 0.2 * curvs[(i + 1) % n];
    }
    curvs.set(smoothBuf);
  }

  cachedRacingLine = { lanes, curvs, signedCurvs };
  return cachedRacingLine;
}

interface ObstacleSample {
  ahead: number;
  latDiff: number;
  oLat: number;
  speed: number;
}

export class NpcRacerManager {
  private npcs: NpcCarInstance[] = [];
  private exhaustSourcesBuf: ExhaustVehicleSource[] = [];
  private skidSourcesBuf: SkidVehicleSource[] = [];
  private destructibleCollidersBuf: DestructibleVehicleCollider[] = [];
  private telemetryDotsBuf: NpcTelemetryDot[] = [];
  private audioSourcesBuf: NpcAudioSource[] = [];
  private sparkEventsBuf: CollisionSparkEvent[] = [];
  private obstaclesBuf: ObstacleSample[] = Array.from({ length: 6 }, () => ({
    ahead: 0,
    latDiff: 0,
    oLat: 0,
    speed: 0,
  }));
  private readonly totalLen = getCircuitLength();
  private readonly signedCurvatures: Float64Array;
  private readonly racingLanes: Float64Array;
  private readonly racingCurvs: Float64Array;
  private readonly isSoftwareGl: boolean;
  private raceElapsed = 0;
  private playerWpHint = 0;
  private playerTotalProgress = 0;
  private tuning: NpcTuningConfig = normalizeNpcTuning(DEFAULT_NPC_TUNING);
  private npcFlags: CarControlFlags = {
    doorsOpen: false,
    headlightsOn: true,
    hazardsOn: false,
    transmissionMode: 'auto',
    driveMode: 'sport',
  };
  private npcSlipstreamFlags: CarControlFlags = {
    doorsOpen: false,
    headlightsOn: true,
    hazardsOn: false,
    transmissionMode: 'auto',
    driveMode: 'sport',
  };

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
    const lineTable = getOptimalRacingLine(this.totalLen);
    this.racingLanes = lineTable.lanes;
    this.racingCurvs = lineTable.curvs;
    this.signedCurvatures = lineTable.signedCurvs;
    this.spawnNpcs(scene, container, shadowGenerator);
    this.applyTuningSideEffects();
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

  public getNpcTuning(): NpcTuningConfig {
    return normalizeNpcTuning(this.tuning);
  }

  private isNpcActive(index: number, npc: NpcCarInstance): boolean {
    if (!this.tuning.enabled) return false;
    if (index >= this.tuning.activeCount) return false;
    const profile = this.tuning.perNpc[npc.spec.id];
    return profile ? profile.enabled : true;
  }

  private buildControllerHandlingTuning(npc: NpcCarInstance): CarHandlingTuning {
    const profile = this.tuning.perNpc[npc.spec.id];
    const indTop = profile?.topSpeedScale ?? 1.0;
    const indAccel = profile?.accelerationScale ?? 1.0;
    const indCorner = profile?.cornerSkillScale ?? 1.0;
    return normalizeHandlingTuning({
      ...DEFAULT_HANDLING_TUNING,
      topSpeedScale: clamp(this.tuning.topSpeedScale * indTop, 0.7, 1.4),
      engineTorqueScale: clamp(this.tuning.accelerationScale * indAccel, 0.6, 1.6),
      lateralGripScale: clamp(this.tuning.lateralGripScale * indCorner, 0.55, 1.5),
      driftSlideScale: clamp(this.tuning.driftTendencyScale, 0.2, 1.7),
      maxDriftAngleScale: clamp(0.95 + (this.tuning.driftTendencyScale - 1) * 0.5, 0.6, 1.8),
      stabilityControl: clamp(this.tuning.tractionControlAssist, 0.0, 1.5),
      brakeForceScale: clamp(this.tuning.brakeForceScale, 0.6, 1.6),
      steerSpeedScale: clamp(this.tuning.steerResponseScale, 0.5, 1.8),
      highSpeedSteerAuthority: clamp(0.95 + (this.tuning.steerResponseScale - 1) * 0.3, 0.4, 1.5),
      counterSteerAssist: clamp(0.85 + this.tuning.tractionControlAssist * 0.25, 0.0, 1.5),
    });
  }

  private resetSingleNpcInstance(npc: NpcCarInstance) {
    const profile = this.tuning.perNpc[npc.spec.id];
    const startLane = profile ? profile.preferredLane : npc.spec.preferredLane;
    npc.controller.resetPosition(npc.spec.startX, npc.spec.startZ);
    npc.prevX = npc.spec.startX;
    npc.prevZ = npc.spec.startZ;
    npc.laneOffset = startLane;
    npc.smoothLane = startLane;
    npc.apexBias = 0;
    npc.avoidOffset = 0;
    npc.avoidLockTimer = 0;
    npc.lockedPassLane = null;
    npc.defendLockTimer = 0;
    npc.defendBlend = 0;
    npc.defendTargetLane = 0;
    npc.brakeErrorCooldown = 0;
    npc.brakeErrorTimer = 0;
    npc.brakeErrorSeverity = 0;
    npc.brakeErrorExitDir = 0;
    npc.wideExitOffset = 0;
    npc.slipstreamTimer = 0;
    npc.completedLaps = 0;
    const startInfo = this.getProgressFromXZ(npc.spec.startX, npc.spec.startZ);
    npc.trackIdx = startInfo.wpIdx;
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
    npc.stuckTimer = 0;
    npc.reverseTimer = 0;
    npc.postReverseTimer = 0;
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
    this.npcSlipstreamFlags = {
      ...this.npcFlags,
    };

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const profile = this.tuning.perNpc[npc.spec.id];
      if (profile && npc.paintMat) {
        npc.paintMat.albedoColor = Color3.FromHexString(profile.cssHex);
      }
      if (profile) {
        npc.laneOffset = profile.preferredLane;
      }
      npc.controller.setHandlingTuning(this.buildControllerHandlingTuning(npc));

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

      // Clone paint & lamp materials per NPC so paint color and independent brake lights never bleed across cars
      const customMatCache = new Map<string, PBRMaterial>();
      for (const node of [root, ...root.getDescendants(false)]) {
        if (!(node instanceof AbstractMesh)) continue;
        node.receiveShadows = true;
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
            customMatCache.set(m.name, hl);
          }
          node.material = hl;
        } else if (m.name === 'Lamp_Taillight') {
          let tl = customMatCache.get(m.name);
          if (!tl) {
            tl = m.clone(`${prefix}Taillight`);
            tl.albedoColor = Color3.FromHexString('#3a0402');
            tl.emissiveColor = Color3.FromHexString('#cc2900');
            tl.emissiveIntensity = 1.2;
            customMatCache.set(m.name, tl);
          }
          node.material = tl;
        } else if (m.name === 'Lamp_Marker' || m.name === 'Lamp_RearMarker') {
          let mk = customMatCache.get(m.name);
          if (!mk) {
            mk = m.clone(`${prefix}${m.name}`);
            customMatCache.set(m.name, mk);
          }
          node.material = mk;
        }
      }

      const rig = extractCarRig(root, prefix);
      aplicarEstiloLowPoly(root.getChildMeshes(false), {
        isCarro: true,
        gerarSombra: false,
        receberSombra: true,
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
      };
      controller.postPhysicsSync(1 / 60, idleInput, this.npcFlags, this.isSoftwareGl);

      const npcShadowCasters: AbstractMesh[] = [];
      const inShadowRange =
        Boolean(shadowGenerator) &&
        Math.abs(spec.startX) <= 64 &&
        Math.abs(spec.startZ) <= 64;
      for (const mesh of root.getChildMeshes(false)) {
        if (isCarShadowCasterMesh(mesh, prefix)) {
          npcShadowCasters.push(mesh);
          if (inShadowRange && shadowGenerator) {
            shadowGenerator.addShadowCaster(mesh, false);
          }
        }
      }

      const startInfo = this.getProgressFromXZ(spec.startX, spec.startZ);
      const paintMat = customMatCache.get('CarPaint_Crimson') ?? null;
      this.npcs.push({
        spec,
        controller,
        paintMat,
        blobShadow,
        shadowCasters: npcShadowCasters,
        inShadowRange,
        runtimeEnabled: true,
        prevX: spec.startX,
        prevZ: spec.startZ,
        trackIdx: startInfo.wpIdx,
        laneOffset: spec.preferredLane,
        smoothLane: spec.preferredLane,
        apexBias: 0,
        avoidOffset: 0,
        avoidLockTimer: 0,
        lockedPassLane: null,
        defendLockTimer: 0,
        defendBlend: 0,
        defendTargetLane: 0,
        brakeErrorCooldown: 0,
        brakeErrorTimer: 0,
        brakeErrorSeverity: 0,
        brakeErrorExitDir: 0,
        wideExitOffset: 0,
        slipstreamTimer: 0,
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
        stuckTimer: 0,
        reverseTimer: 0,
        postReverseTimer: 0,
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
      const inRange =
        Math.abs(npc.controller.pos.x - playerX) <= 64 &&
        Math.abs(npc.controller.pos.z - playerZ) <= 64;
      if (inRange === npc.inShadowRange) continue;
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

  public resetRace() {
    this.raceElapsed = 0;
    this.playerWpHint = 0;
    this.playerTotalProgress = 0;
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
    const n = TRACK_WAYPOINTS.length;
    const segLen = this.totalLen / n;
    const effectiveRaceStarted = raceStarted || this.tuning.ignoreCountdown;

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

    const isLaunchPhase = effectiveRaceStarted && this.raceElapsed < 2.2;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc.runtimeEnabled) continue;

      const profile = this.tuning.perNpc[npc.spec.id];
      const ctrl = npc.controller;
      npc.prevX = ctrl.pos.x;
      npc.prevZ = ctrl.pos.z;

      const npcTotalProg = npc.completedLaps + npc.lapProgress;
      const progDiff = this.playerTotalProgress - npcTotalProg;
      const rawCatchup =
        this.raceElapsed > 3.0 && progDiff > 0.02
          ? clamp((progDiff - 0.02) / 0.10, 0, 1)
          : 0;
      const catchupNorm = rawCatchup * this.tuning.rubberBandStrength;
      const aheadSlowNorm =
        this.raceElapsed > 3.0 && progDiff < -0.025 && this.tuning.slowdownWhenAhead > 0
          ? clamp((-progDiff - 0.025) / 0.10, 0, 1) * this.tuning.slowdownWhenAhead
          : 0;

      const baseCornerSkill =
        (profile?.cornerSkill ?? npc.spec.cornerSkill) *
        this.tuning.cornerSkillScale *
        (profile?.cornerSkillScale ?? 1.0);
      const dynamicCornerSkill = clamp(
        baseCornerSkill * (1.0 + catchupNorm * 0.06 - aheadSlowNorm * 0.10),
        0.55,
        1.55,
      );
      const comfortBrakePaceMult = clamp(
        (1.0 + catchupNorm * 0.07 - aheadSlowNorm * 0.12) * this.tuning.brakeForceScale,
        0.55,
        1.7,
      );

      npc.trackIdx = findNearestWaypointIdx(ctrl.pos.x, ctrl.pos.z, npc.trackIdx);
      const currWp = TRACK_WAYPOINTS[npc.trackIdx];
      const currLat = (ctrl.pos.x - currWp.x) * currWp.rightX + (ctrl.pos.z - currWp.z) * currWp.rightZ;
      const onBridge = isBridgeCorridor(ctrl.pos.x, ctrl.pos.z);
      const safeAsphaltLimit = onBridge ? 4.8 : 5.7;
      const passSafeLimit = onBridge ? 4.2 : 5.1;

      // Failsafe ONLY if an NPC physically tunnels outside the actual 3D perimeter walls (13.75m land / 8.25m bridge)
      const inPitZone = Math.abs(ctrl.pos.x) < 35 && ctrl.pos.z > -62 && ctrl.pos.z < 68;
      const maxBarrierLat = inPitZone ? 38.0 : onBridge ? 11.0 : 16.8;
      if (Math.abs(currLat) > maxBarrierLat) {
        const safeLat = inPitZone ? 31.0 : safeAsphaltLimit;
        const clampedLat = clamp(currLat, -safeLat, safeLat);
        const wpYaw = Math.atan2(currWp.tanX, currWp.tanZ);
        const yDiff = wrapAngle(wpYaw - ctrl.yaw);
        ctrl.syncExternalPose(
          currWp.x + currWp.rightX * clampedLat,
          currWp.z + currWp.rightZ * clampedLat,
          ctrl.yaw + yDiff * 0.65,
          0.82,
        );
      }

      const absSpeed = Math.abs(ctrl.speed);

      // Smooth lookahead corner strength from pre-smoothed signed curvature
      const nearEndStep = Math.max(2, Math.round(28 / segLen));
      let nearPeakSc = 0;
      for (let k = 0; k <= nearEndStep; k++) {
        const sc = this.signedCurvatures[(npc.trackIdx + k) % n];
        if (Math.abs(sc) > Math.abs(nearPeakSc)) nearPeakSc = sc;
      }

      const farStartStep = Math.max(nearEndStep - 1, Math.round(26 / segLen));
      const farEndStep = Math.max(farStartStep + 1, Math.round(72 / segLen));
      let farPeakSc = 0;
      for (let k = farStartStep; k <= farEndStep; k++) {
        const sc = this.signedCurvatures[(npc.trackIdx + k) % n];
        if (Math.abs(sc) > Math.abs(farPeakSc)) farPeakSc = sc;
      }

      const exitStartStep = Math.max(1, Math.round(4 / segLen));
      const exitEndStep = Math.max(exitStartStep + 1, Math.round(28 / segLen));
      let exitPeakSc = 0;
      for (let k = exitStartStep; k <= exitEndStep; k++) {
        const sc = this.signedCurvatures[(npc.trackIdx - k + n) % n];
        if (Math.abs(sc) > Math.abs(exitPeakSc)) exitPeakSc = sc;
      }

      const nearStrength = clamp((Math.abs(nearPeakSc) - 0.0022) / 0.0085, 0, 1);
      const farStrength = clamp((Math.abs(farPeakSc) - 0.0024) / 0.0090, 0, 1);
      const exitStrength = clamp((Math.abs(exitPeakSc) - 0.0028) / 0.0090, 0, 1);

      const cornerTightness = Math.max(nearStrength, farStrength * 0.65);
      const baseLookMeters = isLaunchPhase
        ? 12.0
        : clamp(8.5 + absSpeed * (0.34 - cornerTightness * 0.14), 8.5, 25.0 - cornerTightness * 10.5);
      const lookMeters = Math.abs(currLat) > 6.1 ? clamp(baseLookMeters * 0.85, 8.0, 20.0) : baseLookMeters;

      // Sample nearby traffic, direct trailing pressure & slipstream alignment in track coordinates
      let obsCount = 0;
      let inSlipstreamNow = false;
      let playerAhead = 999;
      let playerLatDiff = 0;
      let underDirectPressure = false;
      const sampleObstacleCar = (ox: number, oz: number, oSpeed: number, isPlayerCar = false) => {
        const dx = ox - ctrl.pos.x;
        const dz = oz - ctrl.pos.z;
        const ahead = dx * currWp.tanX + dz * currWp.tanZ;
        const latDiff = dx * currWp.rightX + dz * currWp.rightZ;
        if (isPlayerCar) {
          playerAhead = ahead;
          playerLatDiff = latDiff;
        }
        if (ahead >= -4.5 && ahead <= 36.0) {
          const slot = this.obstaclesBuf[obsCount++];
          slot.ahead = ahead;
          slot.latDiff = latDiff;
          slot.oLat = currLat + latDiff;
          slot.speed = oSpeed;
        }
        if (ahead >= -14.0 && ahead <= 3.5 && Math.abs(latDiff) < 4.5 && oSpeed > 12.0) {
          underDirectPressure = true;
        }
        if (!isLaunchPhase && ahead >= 3.5 && ahead <= 28.0 && Math.abs(latDiff) < 1.85 && ctrl.speed > 18.0) {
          inSlipstreamNow = true;
        }
      };

      sampleObstacleCar(playerPos.x, playerPos.z, playerPos.speed, true);
      for (let j = 0; j < this.npcs.length; j++) {
        if (i !== j && this.npcs[j].runtimeEnabled) {
          sampleObstacleCar(this.npcs[j].controller.pos.x, this.npcs[j].controller.pos.z, this.npcs[j].controller.speed);
        }
      }

      if (inSlipstreamNow && this.tuning.slipstreamBoostScale > 0.01) {
        npc.slipstreamTimer = 0.45;
      } else {
        npc.slipstreamTimer = Math.max(0, npc.slipstreamTimer - safeDt);
      }
      const hasSlipstream = npc.slipstreamTimer > 0 && this.tuning.slipstreamBoostScale > 0.01;
      const totalTopScale = this.tuning.topSpeedScale * (profile?.topSpeedScale ?? 1.0);
      const slipstreamMult = hasSlipstream ? 1.0 + 0.06 * this.tuning.slipstreamBoostScale : 1.0;
      const aheadTopPenalty = 1.0 - aheadSlowNorm * 0.20;
      const catchupTopBonus = 1.0 + catchupNorm * 0.07;
      const maxCarTop =
        ctrl.spec.gearMaxSpeeds[ctrl.spec.gearMaxSpeeds.length - 1] * 1.05 * totalTopScale;
      const rawTargetTop =
        (profile?.baseTopSpeedMs ?? npc.spec.baseTopSpeedMs) *
        totalTopScale *
        slipstreamMult *
        aheadTopPenalty *
        catchupTopBonus;
      const effectiveTopSpeed = clamp(
        rawTargetTop,
        28,
        Math.max(30, maxCarTop * slipstreamMult * catchupTopBonus),
      );

      npc.defendLockTimer = Math.max(0, npc.defendLockTimer - safeDt);
      npc.brakeErrorCooldown = Math.max(0, npc.brakeErrorCooldown - safeDt);
      npc.brakeErrorTimer = Math.max(0, npc.brakeErrorTimer - safeDt);

      // Sample optimal racing-line curvature up to ~225m ahead within physical tire & braking envelope
      let minEntrySpeed = effectiveTopSpeed;
      const alongSeg = (ctrl.pos.x - currWp.x) * currWp.tanX + (ctrl.pos.z - currWp.z) * currWp.tanZ;
      const maxCheckSteps = Math.round(225 / segLen);
      const npcBrakingBias = profile?.brakingBias ?? npc.spec.brakingBias;
      const npcConsistency = profile?.consistency ?? npc.spec.consistency;
      const maxLatGrip =
        ctrl.spec.peakLatAccel.sport *
        this.tuning.lateralGripScale *
        clamp(0.76 + (dynamicCornerSkill - 1.0) * 0.22, 0.55, 1.15);
      const baseComfortBrake = clamp(12.2 + (dynamicCornerSkill - 1.0) * 2.5, 9.5, 16.5);
      const comfortBrake = clamp(
        baseComfortBrake * (1 + (npcBrakingBias - 1) * 0.22) * comfortBrakePaceMult,
        8.0,
        20.0,
      );
      const brakeDistMargin = (3.2 / npcBrakingBias) * this.tuning.brakeMarginScale;
      for (let k = -1; k <= maxCheckSteps; k++) {
        const idx = (npc.trackIdx + k + n) % n;
        const effCurv = this.racingCurvs[idx];
        if (effCurv > 0.0020) {
          const radius = 1 / effCurv;
          const apexV = Math.sqrt(maxLatGrip * radius);
          const distAhead = Math.max(0, Math.max(0, k * segLen - alongSeg - segLen) - brakeDistMargin);
          const entryV = Math.sqrt(apexV * apexV + 2 * comfortBrake * distAhead);
          if (entryV < minEntrySpeed) minEntrySpeed = entryV;
        }
      }

      // Occasional mild wide exit controlled by errorRateScale + individual consistency
      if (
        !isLaunchPhase &&
        !onBridge &&
        this.tuning.errorRateScale > 0.01 &&
        npc.brakeErrorCooldown <= 0 &&
        nearStrength > 0.35 &&
        minEntrySpeed < ctrl.speed - 1.5 &&
        ctrl.speed > 26.0
      ) {
        npc.brakeErrorCooldown = 9.0 / Math.max(0.5, this.tuning.errorRateScale);
        const baseChance = (1.0 - npcConsistency) * (underDirectPressure ? 2.4 : 1.5);
        const wideChance = clamp(baseChance * this.tuning.errorRateScale, 0.0, 0.65);
        if (Math.random() < wideChance) {
          npc.brakeErrorTimer = 0.85;
          npc.brakeErrorSeverity = 0.45 + Math.random() * 0.35;
          const cornerSign = Math.sign(Math.abs(nearPeakSc) > 0.0018 ? nearPeakSc : farPeakSc);
          npc.brakeErrorExitDir = cornerSign !== 0 ? -cornerSign : 0;
        }
      }
      if (npc.brakeErrorTimer > 0) {
        minEntrySpeed = Math.min(effectiveTopSpeed, minEntrySpeed + 0.85 * npc.brakeErrorSeverity);
      }

      // Commit cleanly to the precomputed optimal Outside-Inside-Outside racing line (zero zig-zag)
      const exactIdx = (((npc.trackIdx + alongSeg / segLen + lookMeters / segLen) % n) + n) % n;
      const wpI0 = Math.floor(exactIdx) % n;
      const wpI1 = (wpI0 + 1) % n;
      const wpFrac = exactIdx - Math.floor(exactIdx);
      const wp0 = TRACK_WAYPOINTS[wpI0];
      const wp1 = TRACK_WAYPOINTS[wpI1];

      const rawRacingLane =
        this.racingLanes[wpI0] + (this.racingLanes[wpI1] - this.racingLanes[wpI0]) * wpFrac;
      const lookSignedCurv =
        this.signedCurvatures[wpI0] +
        (this.signedCurvatures[wpI1] - this.signedCurvatures[wpI0]) * wpFrac;

      const diveInsideScale = 1.0 + clamp((npcBrakingBias - 1.0) * 0.55, -0.05, 0.08);
      const modulatedRacingLane = clamp(rawRacingLane * diveInsideScale, -safeAsphaltLimit, safeAsphaltLimit);

      const lineStrength = Math.max(nearStrength, farStrength, exitStrength);
      const launchLaneWeight = clamp(1.0 - (this.raceElapsed - 1.2) / 2.6, 0, 1);
      const preferredLane = profile?.preferredLane ?? npc.spec.preferredLane;
      const straightLane = clamp(preferredLane * (0.08 + 0.92 * launchLaneWeight), -safeAsphaltLimit, safeAsphaltLimit);
      const rawLineBlend = clamp(
        Math.max(
          1.0 - launchLaneWeight,
          lineStrength * 1.15,
          Math.abs(rawRacingLane) / 2.4,
          Math.abs(lookSignedCurv) / 0.0028,
        ),
        0,
        1,
      );
      const racingLineBlend = clamp(rawLineBlend * this.tuning.racingLineAdherence, 0, 1);
      const naturalLineLane = clamp(
        straightLane * (1 - racingLineBlend) + modulatedRacingLane * racingLineBlend,
        -safeAsphaltLimit,
        safeAsphaltLimit,
      );

      // Gentle defensive inside positioning before corners (no sudden lateral chops)
      const effDefensiveness = clamp(
        (profile?.defensiveness ?? npc.spec.defensiveness) * this.tuning.defensivenessScale,
        0,
        1.4,
      );
      const cornerApproachSc = Math.abs(nearPeakSc) > 0.0018 ? nearPeakSc : farPeakSc;
      const isApproachingBrakeZone =
        Math.abs(cornerApproachSc) > 0.0024 || minEntrySpeed < effectiveTopSpeed - 4.5;
      const playerSideOverlap = playerAhead > -4.2 && Math.abs(playerLatDiff) < 2.8;
      const playerClosingFast = playerPos.speed > ctrl.speed + 6.0 && playerAhead > -6.0;
      if (
        !isLaunchPhase &&
        effDefensiveness >= 0.45 &&
        playerAhead <= -4.5 &&
        playerAhead >= -15.0 &&
        Math.abs(playerLatDiff) < 4.5 &&
        isApproachingBrakeZone &&
        !playerSideOverlap &&
        !playerClosingFast &&
        npc.defendLockTimer <= 0
      ) {
        const insideDir = Math.sign(cornerApproachSc);
        if (insideDir !== 0) {
          npc.defendTargetLane = clamp(
            insideDir * (2.0 + effDefensiveness * 1.6),
            -Math.min(4.6, safeAsphaltLimit),
            Math.min(4.6, safeAsphaltLimit),
          );
          npc.defendLockTimer = 2.6;
        }
      }
      npc.defendBlend = damp(
        npc.defendBlend,
        npc.defendLockTimer > 0 && effDefensiveness > 0.05 ? 1 : 0,
        2.0,
        safeDt,
      );
      const targetWideExit =
        npc.brakeErrorTimer > 0 && npc.brakeErrorExitDir !== 0 && (exitStrength > 0.08 || nearStrength > 0.30)
          ? npc.brakeErrorExitDir * 1.55 * npc.brakeErrorSeverity
          : 0;
      npc.wideExitOffset = damp(npc.wideExitOffset, targetWideExit, 3.6, safeDt);

      const baseLineLane = clamp(
        naturalLineLane +
          (npc.defendTargetLane - naturalLineLane) * npc.defendBlend * clamp(0.35 * this.tuning.defensivenessScale, 0, 0.7) +
          npc.wideExitOffset,
        -safeAsphaltLimit - (npc.brakeErrorTimer > 0 ? 1.8 : 0),
        safeAsphaltLimit + (npc.brakeErrorTimer > 0 ? 1.8 : 0),
      );

      // Clean, decisive overtaking and hysteresis-free side clearance (zero zig-zag)
      npc.avoidLockTimer = Math.max(0, npc.avoidLockTimer - safeDt);
      if (npc.avoidLockTimer <= 0) {
        npc.lockedPassLane = null;
      }
      let targetLaneCmd = baseLineLane;
      let nearestBlockingDist = 999;
      let blockingSpeed = effectiveTopSpeed;

      const effAggression = clamp(
        (profile?.aggression ?? npc.spec.aggression) * this.tuning.aggressionScale,
        0.05,
        1.6,
      );

      if (!isLaunchPhase && (this.tuning.avoidanceStrength > 0.02 || effAggression > 0.15)) {
        let sideClearanceWeight = 0;
        let sideClearanceTarget = baseLineLane;
        let blockerIdx = -1;
        let closestBlockerAhead = 999;
        const inHeavyCorner =
          Math.abs(nearPeakSc) > 0.0052 ||
          Math.abs(farPeakSc) > 0.0058 ||
          minEntrySpeed < ctrl.speed - 4.5;

        const clearanceRadius = 2.6 * clamp(this.tuning.overtakeGapMinScale, 0.6, 1.5);
        for (let k = 0; k < obsCount; k++) {
          const obs = this.obstaclesBuf[k];
          const absLat = Math.abs(obs.latDiff);

          if (this.tuning.avoidanceStrength > 0.02 && obs.ahead >= -3.8 && obs.ahead <= 4.4 && absLat < clearanceRadius) {
            const weight = clamp(((clearanceRadius - absLat) / 1.1) * this.tuning.avoidanceStrength, 0, 1);
            if (weight > sideClearanceWeight) {
              sideClearanceWeight = weight;
              const pushSign = obs.latDiff >= 0 ? -1 : 1;
              sideClearanceTarget = clamp(obs.oLat + pushSign * (2.55 * clamp(this.tuning.overtakeGapMinScale, 0.7, 1.4)), -passSafeLimit, passSafeLimit);
            }
          }

          const blkCheckDist = (inHeavyCorner || absLat < 1.9 ? 14.0 : 10.5) * clamp(this.tuning.avoidanceStrength, 0.35, 1.4);
          if (obs.ahead > 2.2 && obs.ahead <= blkCheckDist && absLat < 2.15 && obs.ahead < nearestBlockingDist) {
            nearestBlockingDist = obs.ahead;
            blockingSpeed = obs.speed;
          }

          const passTriggerDist = 26.0 * clamp(effAggression, 0.5, 1.4);
          if (
            obs.ahead > 3.8 &&
            obs.ahead <= passTriggerDist &&
            (absLat < 2.15 || Math.abs(obs.oLat - baseLineLane) < 1.9) &&
            (ctrl.speed >= obs.speed - 0.5 * effAggression || obs.ahead < 14.0)
          ) {
            if (obs.ahead < closestBlockerAhead) {
              closestBlockerAhead = obs.ahead;
              blockerIdx = k;
            }
          }
        }

        if (npc.lockedPassLane !== null && ((blockerIdx < 0 && sideClearanceWeight < 0.1) || Math.abs(nearPeakSc) > 0.0062)) {
          npc.avoidLockTimer = Math.min(npc.avoidLockTimer, 0.18);
        }

        if (blockerIdx >= 0 && effAggression > 0.12) {
          const lead = this.obstaclesBuf[blockerIdx];
          let leftWall = -passSafeLimit - 0.8;
          let rightWall = passSafeLimit + 0.8;
          for (let m = 0; m < obsCount; m++) {
            if (m === blockerIdx) continue;
            const other = this.obstaclesBuf[m];
            if (other.ahead < -3.0 || other.ahead > 28.0) continue;
            if (other.oLat < lead.oLat - 0.35) {
              leftWall = Math.max(leftWall, other.oLat + 1.15);
            } else if (other.oLat > lead.oLat + 0.35) {
              rightWall = Math.min(rightWall, other.oLat - 1.15);
            }
          }

          const baseCorridor = effAggression >= 1.1 ? 2.15 : effAggression >= 0.85 ? 2.55 : 2.85;
          const minCorridor = baseCorridor * this.tuning.overtakeGapMinScale;
          const spaceLeft = Math.max(0, lead.oLat - 1.20 - leftWall);
          const spaceRight = Math.max(0, rightWall - (lead.oLat + 1.20));
          const allowCornerPass = effAggression > 1.25 || !inHeavyCorner;
          const canPassLeft = spaceLeft >= minCorridor && allowCornerPass;
          const canPassRight = spaceRight >= minCorridor && allowCornerPass;

          if ((canPassLeft || canPassRight) && npc.avoidLockTimer <= 0) {
            const passMargin = 2.65 * clamp(this.tuning.overtakeGapMinScale, 0.75, 1.35);
            const leftLaneCand = clamp(
              Math.min(lead.oLat - passMargin, (leftWall + lead.oLat - 1.20) * 0.5),
              -passSafeLimit,
              passSafeLimit,
            );
            const rightLaneCand = clamp(
              Math.max(lead.oLat + passMargin, (rightWall + lead.oLat + 1.20) * 0.5),
              -passSafeLimit,
              passSafeLimit,
            );
            let passDir = 1;
            if (canPassLeft && !canPassRight) {
              passDir = -1;
            } else if (canPassRight && !canPassLeft) {
              passDir = 1;
            } else if (Math.abs(nearPeakSc) > 0.0022 || Math.abs(farPeakSc) > 0.0024) {
              const insideDir = Math.sign(Math.abs(nearPeakSc) > 0.0022 ? nearPeakSc : farPeakSc);
              passDir = insideDir !== 0 ? insideDir : lead.latDiff >= 0 ? -1 : 1;
            } else {
              passDir = Math.abs(leftLaneCand - currLat) <= Math.abs(rightLaneCand - currLat) ? -1 : 1;
            }

            const rawPassLane = passDir < 0 ? leftLaneCand : rightLaneCand;
            npc.lockedPassLane = clamp(
              clamp(rawPassLane, baseLineLane - 3.8, baseLineLane + 3.8),
              -passSafeLimit,
              passSafeLimit,
            );
            npc.avoidLockTimer = 1.85 / clamp(effAggression, 0.65, 1.35);
          } else if (!canPassLeft && !canPassRight && lead.ahead < nearestBlockingDist) {
            nearestBlockingDist = lead.ahead;
            blockingSpeed = lead.speed;
          }
        }

        if (npc.lockedPassLane !== null && npc.avoidLockTimer > 0) {
          targetLaneCmd = clamp(npc.lockedPassLane, -passSafeLimit, passSafeLimit);
        }

        if (sideClearanceWeight > 0.05) {
          targetLaneCmd = clamp(
            targetLaneCmd + (sideClearanceTarget - targetLaneCmd) * sideClearanceWeight,
            -passSafeLimit,
            passSafeLimit,
          );
          if (Math.abs(currLat) > passSafeLimit - 0.7) {
            nearestBlockingDist = Math.min(nearestBlockingDist, 6.8);
            blockingSpeed = Math.min(blockingSpeed, ctrl.speed * 0.92);
          }
        }
      }

      npc.avoidOffset = damp(npc.avoidOffset, targetLaneCmd - baseLineLane, 2.4 * clamp(this.tuning.avoidanceStrength, 0.5, 1.5), safeDt);

      // Continuous target lane with asymptotic center-pull recovery (zero cross-track overshoot)
      const rawDesiredLane = isLaunchPhase
        ? preferredLane
        : npc.postReverseTimer > 0
          ? 0
          : baseLineLane + npc.avoidOffset;
      const edgeThreshold = onBridge ? 4.8 : 5.75;
      const excessLat = Math.max(0, Math.abs(currLat) - edgeThreshold);
      const centerPullWeight = clamp(excessLat / 1.15, 0, 0.90);
      const targetLane = clamp(
        rawDesiredLane * (1 - centerPullWeight),
        -safeAsphaltLimit,
        safeAsphaltLimit,
      );
      npc.smoothLane = damp(npc.smoothLane, targetLane, isLaunchPhase ? 7.0 : 8.5, safeDt);
      const desiredLane = npc.smoothLane;

      const aimCenterX = wp0.x + (wp1.x - wp0.x) * wpFrac;
      const aimCenterZ = wp0.z + (wp1.z - wp0.z) * wpFrac;
      const rawAimRx = wp0.rightX + (wp1.rightX - wp0.rightX) * wpFrac;
      const rawAimRz = wp0.rightZ + (wp1.rightZ - wp0.rightZ) * wpFrac;
      const aimRLen = Math.hypot(rawAimRx, rawAimRz) || 1;
      const aimX = aimCenterX + (rawAimRx / aimRLen) * desiredLane;
      const aimZ = aimCenterZ + (rawAimRz / aimRLen) * desiredLane;

      const dxAim = aimX - ctrl.pos.x;
      const dzAim = aimZ - ctrl.pos.z;
      const lookDist = Math.max(6.5, Math.hypot(dxAim, dzAim));
      const desiredYaw = Math.atan2(dxAim, dzAim);

      // Smooth continuous heading + curvature-faithful Pure Pursuit with off-track inward recovery
      const cmdVel = ctrl.getCommandedVelocity();
      const velSpeed = Math.hypot(cmdVel.vx, cmdVel.vz);
      const actualTravelYaw = velSpeed > 4.0 ? Math.atan2(cmdVel.vx, cmdVel.vz) : ctrl.yaw;
      const absSlipRad = Math.abs(ctrl.slipAngleRad);
      const slipBlend = clamp((absSlipRad - 0.04) / 0.16, 0, 0.15);
      const travelBlendYaw = ctrl.yaw + wrapAngle(actualTravelYaw - ctrl.yaw) * slipBlend;
      const alpha = wrapAngle(desiredYaw - travelBlendYaw);
      const latRecoveryStart = onBridge ? 4.8 : 5.75;
      const latCorrection =
        Math.abs(currLat) > latRecoveryStart
          ? clamp((currLat - desiredLane) * 0.055, -0.20, 0.20)
          : 0;
      const yawRateDamping =
        nearStrength < 0.12 && farStrength < 0.12
          ? -ctrl.yawRate * 0.03 * clamp(absSpeed / 35.0, 0, 1)
          : 0;

      let purePursuitSteerRad =
        Math.atan((2 * ctrl.spec.wheelbase * Math.sin(alpha)) / lookDist) + latCorrection + yawRateDamping;
      if (absSpeed > 12.0 && (absSlipRad < 0.06 || Math.sign(purePursuitSteerRad) === Math.sign(ctrl.slipAngleRad))) {
        const gripRatio = 1.38 - clamp((absSlipRad - 0.08) / 0.12, 0, 1) * 0.36;
        const maxKinSteerRad = Math.atan(
          (gripRatio * ctrl.spec.peakLatAccel.sport * ctrl.spec.wheelbase) / (absSpeed * absSpeed),
        );
        if (Math.abs(purePursuitSteerRad) > maxKinSteerRad) {
          purePursuitSteerRad = Math.sign(purePursuitSteerRad) * maxKinSteerRad;
        }
      }
      const oversteerCounter =
        absSlipRad > 0.24 && Math.sign(ctrl.slipAngleRad) !== Math.sign(alpha)
          ? -Math.sign(ctrl.slipAngleRad) * (absSlipRad - 0.24) * 0.28
          : 0;
      const desiredSteerRad = purePursuitSteerRad + oversteerCounter;

      const maxSteerRad = ctrl.spec.maxSteerDeg * DEG2RAD;
      const baseSteerSpeedFactor = 0.60 + 0.40 * Math.exp(-absSpeed / 35.5);
      const brakeT = clamp((npc.lastInput.brake - 0.08) / 0.57, 0, 1);
      const brakeTurnAuthority =
        npc.lastInput.brake > 0.08 && ctrl.speed > 2.0
          ? 0.68 + 0.16 * (brakeT * brakeT * (3 - 2 * brakeT))
          : 0;
      const steerSpeedFactor = Math.max(baseSteerSpeedFactor, brakeTurnAuthority);
      const shapedTarget = clamp(desiredSteerRad / Math.max(0.05, maxSteerRad * steerSpeedFactor), -1, 1);
      const absShaped = Math.abs(shapedTarget);
      const invQuadMag = (Math.sqrt(0.38 * 0.38 + 4 * 0.62 * absShaped) - 0.38) / (2 * 0.62);
      const targetSteerInput = Math.sign(shapedTarget) * clamp(invQuadMag, 0, 1);
      const steerInput = damp(
        npc.lastInput.steerInput,
        targetSteerInput,
        (absSlipRad > 0.12 || nearStrength > 0.25 ? 14.5 : 10.5) * this.tuning.steerResponseScale,
        safeDt,
      );

      let npcInput: CarInputState;
      if (!effectiveRaceStarted) {
        npc.stuckTimer = 0;
        npc.reverseTimer = 0;
        npc.postReverseTimer = 0;
        npcInput = {
          throttle: 0,
          brake: 0,
          steerInput: 0,
          handbrake: true,
          revBlip: false,
        };
      } else {
        const stuckTriggerSec = 1.2 / clamp(this.tuning.stuckRecoverySpeed, 0.3, 2.2);
        if (this.raceElapsed > 3.0 && absSpeed < 2.2 && npc.reverseTimer <= 0) {
          npc.stuckTimer += safeDt;
          if (npc.stuckTimer > stuckTriggerSec) {
            const fwdX = Math.sin(ctrl.yaw);
            const fwdZ = Math.cos(ctrl.yaw);
            const carRightX = fwdZ;
            const carRightZ = -fwdX;
            let blockedAhead = false;
            let blockedBehind = false;

            const checkCarBlockage = (ox: number, oz: number) => {
              const dx = ox - ctrl.pos.x;
              const dz = oz - ctrl.pos.z;
              const carAhead = dx * fwdX + dz * fwdZ;
              const carLat = dx * carRightX + dz * carRightZ;
              if (Math.abs(carLat) < 2.6) {
                if (carAhead > 0.3 && carAhead < 6.0) blockedAhead = true;
                if (carAhead < -0.3 && carAhead > -6.0) blockedBehind = true;
              }
            };
            checkCarBlockage(playerPos.x, playerPos.z);
            for (let j = 0; j < this.npcs.length; j++) {
              if (i !== j && this.npcs[j].runtimeEnabled) {
                checkCarBlockage(this.npcs[j].controller.pos.x, this.npcs[j].controller.pos.z);
              }
            }

            if (Math.abs(currLat) > 6.6) {
              const frontLat =
                (ctrl.pos.x + fwdX * 3.5 - currWp.x) * currWp.rightX +
                (ctrl.pos.z + fwdZ * 3.5 - currWp.z) * currWp.rightZ;
              const rearLat =
                (ctrl.pos.x - fwdX * 3.5 - currWp.x) * currWp.rightX +
                (ctrl.pos.z - fwdZ * 3.5 - currWp.z) * currWp.rightZ;
              if (Math.abs(frontLat) > Math.abs(currLat) + 0.25) blockedAhead = true;
              if (Math.abs(rearLat) > Math.abs(currLat) + 0.25) blockedBehind = true;
            }

            npc.stuckTimer = 0;
            if (blockedBehind && !blockedAhead) {
              npc.postReverseTimer = 0.6;
            } else {
              npc.reverseTimer = 0.85;
            }
          }
        } else {
          npc.stuckTimer = Math.max(0, npc.stuckTimer - safeDt * 2.0);
        }

        if (npc.reverseTimer > 0) {
          npc.reverseTimer = Math.max(0, npc.reverseTimer - safeDt);
          if (npc.reverseTimer === 0) {
            npc.postReverseTimer = 0.6;
          }
          const wpYaw = Math.atan2(currWp.tanX, currWp.tanZ);
          const wallSide = Math.abs(currLat) > 0.8 ? Math.sign(currLat) : 0;
          const targetReverseYaw = wpYaw - wallSide * 0.42;
          const revYawErr = wrapAngle(targetReverseYaw - ctrl.yaw);
          const reverseSteer =
            Math.abs(revYawErr) > 0.04 ? clamp(-revYawErr * 2.6, -1, 1) : 0;
          npcInput = {
            throttle: 0,
            brake: 0.9,
            steerInput: reverseSteer,
            handbrake: false,
            revBlip: false,
          };
        } else if (npc.postReverseTimer > 0) {
          npc.postReverseTimer = Math.max(0, npc.postReverseTimer - safeDt);
          npcInput = {
            throttle: 0.65,
            brake: 0,
            steerInput,
            handbrake: false,
            revBlip: false,
          };
        } else {
          const hasNitroCharge = ctrl.nitroActive ? ctrl.nitro > 0.005 : ctrl.nitro > 0.16;
          const straightStableAlignment =
            Math.abs(steerInput) < 0.15 &&
            nearStrength < 0.30 &&
            ctrl.speed > 6.0 &&
            minEntrySpeed > ctrl.speed + 4.0 &&
            this.tuning.throttleLimit >= 0.85 &&
            !(nearestBlockingDist < 11.0 && ctrl.speed > blockingSpeed + 0.5);
          const wantsNitro = hasNitroCharge && straightStableAlignment;
          const nitroTopHeadroom = wantsNitro || ctrl.nitroActive ? 1.10 : 1.0;

          let goalV = Math.max(12.0, Math.min(effectiveTopSpeed * nitroTopHeadroom, minEntrySpeed));
          if (!isLaunchPhase && nearestBlockingDist < 16.0 && ctrl.speed > blockingSpeed + 0.3) {
            const gapRatio = clamp((nearestBlockingDist - 6.8) / 9.2, 0, 1);
            const trafficCap = Math.max(12.0, blockingSpeed * (0.78 + 0.22 * gapRatio));
            goalV = Math.min(goalV, trafficCap);
          }
          // Trim speed gently only if drifting beyond the +/-6.2m racing asphalt edge
          if (nearStrength > 0.25 && Math.sign(currLat) === -Math.sign(nearPeakSc) && Math.abs(currLat) > 6.1) {
            goalV *= clamp(1.0 - (Math.abs(currLat) - 6.1) * 0.08, 0.84, 1.0);
          }
          if (Math.abs(currLat) > 6.6) {
            goalV *= clamp(1.0 - (Math.abs(currLat) - 6.6) * 0.14, 0.65, 0.96);
          }

          const speedDiff = goalV - ctrl.speed;
          let throttle = 0;
          let brake = 0;
          const exitThrottleBoost =
            npcBrakingBias < 1.0 && exitStrength > 0.15 && nearStrength < 0.45
              ? (1.0 - npcBrakingBias) * 1.5
              : 0;
          const slipBoost = hasSlipstream && speedDiff > 0.2 ? 0.15 * this.tuning.slipstreamBoostScale : 0;
          if (speedDiff >= (hasSlipstream ? 0.25 : 0.30)) {
            throttle = 1.0;
          } else if (speedDiff >= -0.15) {
            const t = (speedDiff + 0.15) / 0.45;
            throttle = clamp(0.76 + slipBoost + exitThrottleBoost + t * 0.24, 0.76, 1.0);
          } else if (speedDiff >= -0.55) {
            const t = (speedDiff + 0.55) / 0.40;
            throttle = clamp(t * 0.35, 0, 0.35);
          } else {
            const rawBrake = clamp((-speedDiff - 0.40) / 2.2, 0.12, 1.0);
            brake = damp(npc.lastInput.brake, rawBrake, 14.0, safeDt);
          }

          // Smooth exit traction control scaled by tractionControlAssist
          if (this.tuning.tractionControlAssist > 0.05 && absSlipRad > 0.115 && throttle > 0.35) {
            const slipExcess = clamp((absSlipRad - 0.115) / 0.12, 0, 1);
            const exitCapBonus = (npcConsistency - 0.88) * 0.45;
            const rawMaxAllowed = clamp(0.86 + exitCapBonus - slipExcess * 0.26, 0.62, 0.92);
            const tcsStrength = clamp(this.tuning.tractionControlAssist, 0, 1.5);
            const maxAllowedThrottle = clamp(1.0 - (1.0 - rawMaxAllowed) * tcsStrength, 0.5, 1.0);
            throttle = Math.min(throttle, maxAllowedThrottle);
          } else if (this.tuning.tractionControlAssist > 0.2 && absSpeed < 22.0 && Math.abs(steerInput) > 0.32 && absSlipRad > 0.068 && throttle > 0.84) {
            throttle = 0.84;
          }

          throttle = Math.min(throttle, this.tuning.throttleLimit);
          const nitroActiveCmd = wantsNitro && brake <= 0.05 && throttle >= 0.85;

          npcInput = {
            throttle,
            brake,
            steerInput,
            handbrake: false,
            revBlip: false,
            nitro: nitroActiveCmd,
            slipstreamDraft: hasSlipstream ? clamp(this.tuning.slipstreamBoostScale, 0, 2) : 0,
          };
        }
      }

      const activeFlags = hasSlipstream ? this.npcSlipstreamFlags : this.npcFlags;
      npc.lastInput = npcInput;
      ctrl.prePhysicsStep(safeDt, npcInput, activeFlags);
    }
  }

  public postPhysicsSync(dt: number) {
    const safeDt = Math.min(dt, 0.05);
    const n = TRACK_WAYPOINTS.length;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (!npc.runtimeEnabled) continue;
      const ctrl = npc.controller;
      const activeFlags = npc.slipstreamTimer > 0 ? this.npcSlipstreamFlags : this.npcFlags;
      const telemetry = ctrl.postPhysicsSync(safeDt, npc.lastInput, activeFlags, this.isSoftwareGl);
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

      const groundDeltaY = driveSurfaceHeightAt(ctrl.pos.x, ctrl.pos.z).y - ctrl.rig.root.position.y;
      npc.blobShadow.position.y = Math.max(-0.08, groundDeltaY + 0.02);

      npc.trackIdx = findNearestWaypointIdx(ctrl.pos.x, ctrl.pos.z, npc.trackIdx);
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
    this.skidSourcesBuf = [];
    this.sparkEventsBuf = [];
    this.destructibleCollidersBuf = [];
    this.telemetryDotsBuf = [];
    this.audioSourcesBuf = [];
  }
}
