import initJolt from 'jolt-physics';
import type JoltTypes from 'jolt-physics';
import type {
  CarHandlingTuning,
  DriveMode,
  TransmissionMode,
  VehicleSpec,
} from '../vehicles/vehicleSpecs';
import type { EngineNativeParams } from './vehiclePhysicsEngine';

type JoltModule = typeof JoltTypes;

const LAYER_NON_MOVING = 0;
const LAYER_MOVING = 1;
const NUM_OBJECT_LAYERS = 2;
const BP_LAYER_NON_MOVING = 0;
const BP_LAYER_MOVING = 1;
const NUM_BP_LAYERS = 2;

// Wide single oriented road slab avoids edge seams and wheel contact dropouts at all speeds.
const ROAD_SLAB_HALF_W = 48;
const ROAD_SLAB_HALF_L = 48;
const ROAD_SLAB_HALF_H = 0.5;

let joltPromise: Promise<JoltModule> | null = null;
let joltInstance: JoltModule | null = null;
let joltError: string | null = null;

export function getJoltModule(): JoltModule | null {
  return joltInstance;
}

export function getJoltLoadError(): string | null {
  return joltError;
}

export function isJoltReady(): boolean {
  return joltInstance !== null;
}

export function ensureJoltReady(): Promise<JoltModule> {
  if (joltInstance) return Promise.resolve(joltInstance);
  if (!joltPromise) {
    joltPromise = initJolt()
      .then((mod) => {
        joltInstance = mod as unknown as JoltModule;
        joltError = null;
        return joltInstance;
      })
      .catch((err) => {
        joltError = err instanceof Error ? err.message : String(err);
        joltPromise = null;
        throw err;
      });
  }
  return joltPromise;
}

export interface JoltWheelInput {
  worldX: number;
  worldZ: number;
  groundY: number;
  offRoadBlend: number;
  curbFactor: number;
}

export interface JoltStepParams {
  dt: number;
  posX: number;
  posZ: number;
  yaw: number;
  avgGroundY: number;
  throttle: number;
  brake: number;
  steerInput: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  revBlip: boolean;
  draftFactor: number;
  driveMode: DriveMode;
  transmissionMode: TransmissionMode;
  requestedGear: number; // -1 = R, 0 = N, 1..6 (used when manual)
  tuning: CarHandlingTuning;
  nativeParams?: EngineNativeParams;
  speedLimitMps: number;
  maxReverseSpeedMps: number;
  wheels: readonly [JoltWheelInput, JoltWheelInput, JoltWheelInput, JoltWheelInput];
}

export interface JoltStepResult {
  speed: number;
  latVel: number;
  yawRate: number;
  longAccel: number;
  latAccel: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..N
  clutchFriction: number;
  isSwitchingGear: boolean;
  pitchRad: number;
  rollRad: number;
  wheelOmega: [number, number, number, number];
  wheelTravelM: [number, number, number, number];
  wheelLongSlip: [number, number, number, number];
  wheelLatSlip: [number, number, number, number];
  wheelHasContact: [boolean, boolean, boolean, boolean];
  heaveOffset: number;
  wheelspinSlip: number;
  slipRatio: number;
  slipAngleFront: number;
  slipAngleRear: number;
  brakeLock: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * dt);
}

function resolveDrivetrain(spec: VehicleSpec): 'rwd' | 'fwd' | 'awd' {
  switch (spec.id) {
    case 'i30':
      return 'fwd';
    case 'baja_buggy':
    case 'urus':
    case 'carro_rally':
      return 'awd';
    case 'challenger':
    case 'porsche_911':
    default:
      return 'rwd';
  }
}

function getEngineParams(spec: VehicleSpec): {
  minRpm: number;
  maxRpm: number;
  shiftUpRpm: number;
  shiftDownRpm: number;
  maxTorqueNm: number;
  inertia: number;
  angularDamping: number;
  torquePoints: ReadonlyArray<[number, number]>;
} {
  const firstGear = spec.gearRatios[0] ?? 3.1;
  const wheelR = Math.max(0.28, (spec.frontRadius + spec.rearRadius) * 0.5);
  const targetAccel = Math.max(12.5, spec.gearTorque[0] ?? 14.0);
  const computedTorque = (spec.mass * targetAccel * wheelR) / (firstGear * spec.finalDrive * 0.72);
  // Extra punch for heavier vehicles so 0-100 km/h stays crisp (~3.5-4.3s) across the garage
  const massBoost = spec.mass >= 2000 ? 1.28 : 1.0;

  switch (spec.torqueProfile) {
    case 'turbo_hatch':
      return {
        minRpm: 850,
        maxRpm: 6800,
        shiftUpRpm: 6400,
        shiftDownRpm: 3550,
        maxTorqueNm: clamp(computedTorque * massBoost, 480, 1250),
        inertia: 0.34,
        angularDamping: 0.22,
        torquePoints: [
          [0.0, 0.78],
          [0.25, 0.94],
          [0.55, 1.0],
          [0.8, 0.96],
          [1.0, 0.86],
        ],
      };
    case 'rally_turbo':
      return {
        minRpm: 900,
        maxRpm: 7200,
        shiftUpRpm: 6800,
        shiftDownRpm: 3700,
        maxTorqueNm: clamp(computedTorque * massBoost, 500, 1450),
        inertia: 0.3,
        angularDamping: 0.2,
        torquePoints: [
          [0.0, 0.8],
          [0.25, 0.95],
          [0.55, 1.0],
          [0.8, 0.97],
          [1.0, 0.88],
        ],
      };
    case 'baja_offroad':
      return {
        minRpm: 820,
        maxRpm: 6200,
        shiftUpRpm: 5800,
        shiftDownRpm: 3200,
        maxTorqueNm: clamp(computedTorque * massBoost, 560, 1400),
        inertia: 0.42,
        angularDamping: 0.24,
        torquePoints: [
          [0.0, 0.84],
          [0.25, 0.96],
          [0.5, 1.0],
          [0.75, 0.95],
          [1.0, 0.84],
        ],
      };
    case 'flat6_sport':
      return {
        minRpm: 900,
        maxRpm: 7200,
        shiftUpRpm: 6800,
        shiftDownRpm: 3750,
        maxTorqueNm: clamp(computedTorque * massBoost, 580, 2200),
        inertia: 0.32,
        angularDamping: 0.2,
        torquePoints: [
          [0.0, 0.78],
          [0.25, 0.92],
          [0.55, 1.0],
          [0.82, 0.98],
          [1.0, 0.9],
        ],
      };
    case 'v8_muscle':
    default:
      return {
        minRpm: 800,
        maxRpm: 6600,
        shiftUpRpm: 6200,
        shiftDownRpm: 3400,
        maxTorqueNm: clamp(computedTorque * massBoost, 680, 1900),
        inertia: 0.36,
        angularDamping: 0.22,
        torquePoints: [
          [0.0, 0.82],
          [0.25, 0.95],
          [0.55, 1.0],
          [0.8, 0.98],
          [1.0, 0.9],
        ],
      };
  }
}

function quatFromBasis(
  lx: number,
  ly: number,
  lz: number,
  ux: number,
  uy: number,
  uz: number,
  fx: number,
  fy: number,
  fz: number,
): [number, number, number, number] {
  // Right-handed rotation matrix columns: X=left, Y=up, Z=forward
  const m00 = lx, m01 = ux, m02 = fx;
  const m10 = ly, m11 = uy, m12 = fy;
  const m20 = lz, m21 = uz, m22 = fz;
  const trace = m00 + m11 + m22;
  let qw: number, qx: number, qy: number, qz: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1.0) * 2;
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  const inv = 1 / Math.max(1e-8, Math.hypot(qx, qy, qz, qw));
  return [qx * inv, qy * inv, qz * inv, qw * inv];
}

/**
 * Full Jolt Physics WheeledVehicleController engine wrapper.
 * Uses:
 * - Real OffsetCenterOfMass rigid body chassis
 * - 4x WheelSettingsWV with slip-based longitudinal & lateral LinearCurve tire models
 * - Real swept-cylinder tire contact casting (VehicleCollisionTesterCastCylinder)
 * - Single wide oriented road slab aligned to the 4-wheel road normal (zero seams/dropouts)
 * - Correctly scaled VehicleAntiRollBar sway bars (Jolt native scale ~1000-2200 N/m)
 * - Real VehicleEngineSettings with torque curve, inertia, and angular damping
 * - Real VehicleTransmissionSettings (auto/manual, gear ratios, fast clutch)
 * - Real VehicleDifferentialSettings (limited-slip differentials)
 * - Real per-wheel friction callback + TCS + speed-sensitive steering + ESC
 */
export class JoltVehiclePhysics {
  private readonly J: JoltModule;
  private readonly spec: VehicleSpec;
  private readonly drivetrain: 'rwd' | 'fwd' | 'awd';
  private readonly isNpc: boolean;

  private joltInterface: JoltTypes.JoltInterface;
  private physicsSystem: JoltTypes.PhysicsSystem;
  private bodyInterface: JoltTypes.BodyInterface;
  private carBody: JoltTypes.Body;
  private carBodyId: JoltTypes.BodyID;
  private constraint: JoltTypes.VehicleConstraint;
  private controller: JoltTypes.WheeledVehicleController;
  private stepListener: JoltTypes.VehicleConstraintStepListener;
  private callbacks: JoltTypes.VehicleConstraintCallbacksJS | null = null;
  private tester: JoltTypes.VehicleCollisionTesterCastCylinder;
  private roadSlabId: JoltTypes.BodyID;

  private readonly wheelEqLen: number;
  private readonly wheelAttachY: number;
  private readonly wheelRadiusAvg: number;
  private readonly baseFrontSteerRad: number;
  private readonly baseBrakeTorqueFront: number;
  private readonly baseBrakeTorqueRear: number;
  private readonly totalBaseBrakeTorque: number;
  private readonly baseHandbrakeTorque: number;
  private readonly baseAntiRollFront: number;
  private readonly baseAntiRollRear: number;
  private readonly baseSuspFreq: number;
  private readonly baseSuspDamping: number;
  private readonly baseSuspMaxLen: number;
  private readonly baseSuspExpectedSag: number;
  private readonly baseFrontSplit: number;
  private readonly baseEngineInertia: number;
  private readonly baseEngineAngularDamping: number;
  private readonly baseSwitchTime = 0.06;
  private readonly baseClutchReleaseTime = 0.04;
  private readonly baseShiftUpRpm: number;
  private readonly baseShiftDownRpm: number;
  private readonly baseLinearDamping = 0.02;
  private readonly baseAngularDamping = 0.16;
  private readonly baseClutchStrength = 80.0;
  private readonly baseLimitedSlipRatio = 1.45;
  private readonly baseMaxPitchRollAngle = 0.32;
  private readonly wheelFrictionMult: [number, number, number, number] = [1, 1, 1, 1];
  private readonly wheelLatGripBias: [number, number, number, number] = [1, 1, 1, 1];
  private readonly wheelLongGripBias: [number, number, number, number] = [1, 1, 1, 1];
  private currentWheelEqLen: number;

  private lastSpeed = 0;
  private lastLatVel = 0;
  private lastYaw = 0;
  private steerState = 0;
  private tcsFactor = 1.0;
  private initializedPose = false;
  private lastTransmissionMode: TransmissionMode = 'auto';
  private lastSuspScale = 1.0;
  private lastDampingScale = 1.0;
  private lastRideHeightScale = 1.0;
  private lastWeightScale = 1.0;
  private lastArbFrontScale = 1.0;
  private lastArbRearScale = 1.0;
  private lastClutchScale = 1.0;
  private lastLsdScale = 1.0;
  private lastDriveBiasOffset = 0.0;
  private lastMaxTiltScale = 1.0;
  private lastBrakeScale = 1.0;
  private lastBrakeBiasFront = 0.67;
  private lastHbScale = 1.0;
  private lastEngInertiaScale = 1.0;
  private lastEngDampingScale = 1.0;
  private lastShiftTimeScale = 1.0;
  private lastShiftUpRpmScale = 1.0;
  private lastShiftDownRpmScale = 1.0;
  private lastLinDampScale = 1.0;
  private lastAngDampScale = 1.0;
  private lastVelSteps = 10;
  private lastPosSteps = 2;
  private disposed = false;

  // Scratch vectors to avoid per-frame WASM allocations
  private readonly tmpVec3A: JoltTypes.Vec3;
  private readonly tmpVec3B: JoltTypes.Vec3;
  private readonly tmpRVec3: JoltTypes.RVec3;
  private readonly tmpQuat: JoltTypes.Quat;
  private readonly wheelOmegaOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelTravelOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelLongSlipOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelLatSlipOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelContactOut: [boolean, boolean, boolean, boolean] = [true, true, true, true];
  private readonly result: JoltStepResult = {
    speed: 0,
    latVel: 0,
    yawRate: 0,
    longAccel: 0,
    latAccel: 0,
    rpm: 840,
    gear: 1,
    clutchFriction: 1,
    isSwitchingGear: false,
    pitchRad: 0,
    rollRad: 0,
    wheelOmega: this.wheelOmegaOut,
    wheelTravelM: this.wheelTravelOut,
    wheelLongSlip: this.wheelLongSlipOut,
    wheelLatSlip: this.wheelLatSlipOut,
    wheelHasContact: this.wheelContactOut,
    heaveOffset: 0,
    wheelspinSlip: 0,
    slipRatio: 0,
    slipAngleFront: 0,
    slipAngleRear: 0,
    brakeLock: 0,
  };

  constructor(J: JoltModule, spec: VehicleSpec, isNpc = false) {
    this.J = J;
    this.spec = spec;
    this.drivetrain = resolveDrivetrain(spec);
    this.isNpc = isNpc;

    this.tmpVec3A = new J.Vec3(0, 0, 0);
    this.tmpVec3B = new J.Vec3(0, 0, 0);
    this.tmpRVec3 = new J.RVec3(0, 0, 0);
    this.tmpQuat = new J.Quat(0, 0, 0, 1);

    // 1. Setup collision layers (Ground = 0, Vehicle = 1)
    const objectFilter = new J.ObjectLayerPairFilterTable(NUM_OBJECT_LAYERS);
    objectFilter.EnableCollision(LAYER_NON_MOVING, LAYER_MOVING);

    const bpInterface = new J.BroadPhaseLayerInterfaceTable(NUM_OBJECT_LAYERS, NUM_BP_LAYERS);
    bpInterface.MapObjectToBroadPhaseLayer(LAYER_NON_MOVING, new J.BroadPhaseLayer(BP_LAYER_NON_MOVING));
    bpInterface.MapObjectToBroadPhaseLayer(LAYER_MOVING, new J.BroadPhaseLayer(BP_LAYER_MOVING));

    const objVsBpFilter = new J.ObjectVsBroadPhaseLayerFilterTable(
      bpInterface,
      NUM_BP_LAYERS,
      objectFilter,
      NUM_OBJECT_LAYERS,
    );

    const settings = new J.JoltSettings();
    settings.mMaxBodies = 16;
    settings.mMaxBodyPairs = 32;
    settings.mMaxContactConstraints = 32;
    settings.mObjectLayerPairFilter = objectFilter;
    settings.mBroadPhaseLayerInterface = bpInterface;
    settings.mObjectVsBroadPhaseLayerFilter = objVsBpFilter;

    this.joltInterface = new J.JoltInterface(settings);
    J.destroy(settings);
    this.physicsSystem = this.joltInterface.GetPhysicsSystem();
    this.physicsSystem.SetGravity(new J.Vec3(0, -9.81, 0));
    this.bodyInterface = this.physicsSystem.GetBodyInterface();

    // 2. Single wide oriented static road slab (eliminates seam snags & wheel dropouts)
    const slabShape = new J.BoxShapeSettings(
      new J.Vec3(ROAD_SLAB_HALF_W, ROAD_SLAB_HALF_H, ROAD_SLAB_HALF_L),
    )
      .Create()
      .Get();
    const slabBcs = new J.BodyCreationSettings(
      slabShape,
      new J.RVec3(0, -ROAD_SLAB_HALF_H, 0),
      new J.Quat(0, 0, 0, 1),
      J.EMotionType_Static,
      LAYER_NON_MOVING,
    );
    slabBcs.mFriction = 1.0;
    slabBcs.mRestitution = 0.0;
    this.roadSlabId = this.bodyInterface.CreateAndAddBody(slabBcs, J.EActivation_DontActivate);
    J.destroy(slabBcs);

    // 3. Create real rigid-body car chassis with lowered offset center of mass
    const boxW = clamp(spec.physBoxSize[0] * 0.5, 0.72, 1.25);
    const boxH = clamp(spec.physBoxSize[1] * 0.34, 0.32, 0.55);
    const boxL = clamp(spec.physBoxSize[2] * 0.48, 1.85, 2.75);
    const isOffroad = spec.id === 'baja_buggy';
    const isSuv = spec.id === 'urus';
    const frontWeight =
      spec.id === 'porsche_911'
        ? 0.39
        : spec.id === 'baja_buggy'
          ? 0.42
          : spec.id === 'i30'
            ? 0.60
            : spec.id === 'carro_rally'
              ? 0.53
              : 0.52;
    const comZ = (frontWeight - 0.5) * spec.wheelbase;
    const comY = isOffroad ? -0.22 : isSuv ? -0.28 : -0.34;

    const baseBox = new J.BoxShapeSettings(new J.Vec3(boxW, boxH, boxL));
    const comShapeSettings = new J.OffsetCenterOfMassShapeSettings(new J.Vec3(0, comY, comZ), baseBox);
    const carShape = comShapeSettings.Create().Get();

    this.wheelRadiusAvg = (spec.frontRadius + spec.rearRadius) * 0.5;
    this.wheelAttachY = -boxH * 0.45;
    this.baseFrontSteerRad = (clamp(spec.maxSteerDeg, 28, 42) * Math.PI) / 180;
    this.baseSuspFreq = isOffroad ? 1.50 : isSuv ? 1.70 : 1.85;
    this.baseSuspDamping = isOffroad ? 0.62 : 0.72;
    // Jolt's native VehicleAntiRollBar default stiffness is 1000 N/m; exceeding ~3500 causes instability at 60 Hz.
    this.baseAntiRollFront = isOffroad ? 1100 : isSuv ? 1850 : 1650;
    this.baseAntiRollRear = isOffroad ? 1000 : isSuv ? 1700 : 1500;
    this.baseBrakeTorqueFront = spec.mass * 3.1;
    this.baseBrakeTorqueRear = spec.mass * 1.55;
    this.totalBaseBrakeTorque = this.baseBrakeTorqueFront + this.baseBrakeTorqueRear;
    this.baseHandbrakeTorque = spec.mass * 3.2;

    // Exact static spring equilibrium length so car spawns planted with zero bounce
    const omega = 2 * Math.PI * this.baseSuspFreq;
    const expectedSag = 9.81 / (omega * omega);
    const suspMin = 0.08;
    const suspMax = (isOffroad ? 0.46 : 0.34) + expectedSag;
    this.baseSuspExpectedSag = expectedSag;
    this.baseSuspMaxLen = suspMax;
    this.wheelEqLen = suspMax - expectedSag;
    this.currentWheelEqLen = this.wheelEqLen;

    const startBodyY = this.wheelRadiusAvg + this.currentWheelEqLen - this.wheelAttachY;
    const carBcs = new J.BodyCreationSettings(
      carShape,
      new J.RVec3(0, startBodyY, 0),
      new J.Quat(0, 0, 0, 1),
      J.EMotionType_Dynamic,
      LAYER_MOVING,
    );
    carBcs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia;
    carBcs.mMassPropertiesOverride.mMass = spec.mass;
    carBcs.mLinearDamping = this.baseLinearDamping;
    carBcs.mAngularDamping = this.baseAngularDamping;
    carBcs.mAllowSleeping = false;
    this.carBody = this.bodyInterface.CreateBody(carBcs);
    this.carBodyId = this.carBody.GetID();
    this.bodyInterface.AddBody(this.carBodyId, J.EActivation_Activate);
    J.destroy(carBcs);

    // 4. Configure VehicleConstraint + 4x WheelSettingsWV + tire friction LinearCurves
    const vehicleSettings = new J.VehicleConstraintSettings();
    vehicleSettings.mUp = new J.Vec3(0, 1, 0);
    vehicleSettings.mForward = new J.Vec3(0, 0, 1);
    vehicleSettings.mMaxPitchRollAngle = this.baseMaxPitchRollAngle;

    const makeLongCurve = () => {
      const peak = isOffroad ? 2.10 : 2.30;
      const c = new J.LinearCurve();
      c.Reserve(5);
      c.AddPoint(0.0, 0.0);
      c.AddPoint(0.05, peak * 0.86);
      c.AddPoint(0.14, peak);
      c.AddPoint(0.60, peak * 0.95);
      c.AddPoint(1.50, peak * 0.90);
      c.Sort();
      return c;
    };

    const makeLatCurve = (isFront: boolean) => {
      const peakGrip = isOffroad
        ? isFront ? 1.66 : 1.74
        : spec.id === 'porsche_911'
          ? isFront ? 1.82 : 1.98
          : spec.id === 'urus'
            ? isFront ? 1.76 : 1.90
            : isFront ? 1.78 : 1.94;
      const c = new J.LinearCurve();
      c.Reserve(5);
      c.AddPoint(0.0, 0.0);
      c.AddPoint(2.0, peakGrip * 0.72);
      c.AddPoint(5.5, peakGrip);
      c.AddPoint(14.0, peakGrip * 0.97);
      c.AddPoint(30.0, peakGrip * 0.88);
      c.Sort();
      return c;
    };

    const wheelDefs: ReadonlyArray<{
      x: number;
      z: number;
      radius: number;
      width: number;
      isFront: boolean;
    }> = [
      {
        x: spec.frontHalfTrack,
        z: spec.frontTireZ,
        radius: spec.frontRadius,
        width: Math.max(0.24, spec.frontHalfTireW * 2),
        isFront: true,
      },
      {
        x: -spec.frontHalfTrack,
        z: spec.frontTireZ,
        radius: spec.frontRadius,
        width: Math.max(0.24, spec.frontHalfTireW * 2),
        isFront: true,
      },
      {
        x: spec.rearHalfTrack,
        z: spec.rearTireZ,
        radius: spec.rearRadius,
        width: Math.max(0.26, spec.rearHalfTireW * 2),
        isFront: false,
      },
      {
        x: -spec.rearHalfTrack,
        z: spec.rearTireZ,
        radius: spec.rearRadius,
        width: Math.max(0.26, spec.rearHalfTireW * 2),
        isFront: false,
      },
    ];

    for (const wd of wheelDefs) {
      const ws = new J.WheelSettingsWV();
      ws.mPosition = new J.Vec3(wd.x, this.wheelAttachY, wd.z);
      ws.mSuspensionDirection = new J.Vec3(0, -1, 0);
      ws.mSteeringAxis = new J.Vec3(0, 1, 0);
      ws.mWheelUp = new J.Vec3(0, 1, 0);
      ws.mWheelForward = new J.Vec3(0, 0, 1);
      ws.mEnableSuspensionForcePoint = false;
      ws.mRadius = wd.radius;
      ws.mWidth = wd.width;
      ws.mSuspensionMinLength = suspMin;
      ws.mSuspensionMaxLength = suspMax;
      ws.mSuspensionPreloadLength = 0.0;
      ws.mSuspensionSpring.mMode = J.ESpringMode_FrequencyAndDamping;
      ws.mSuspensionSpring.mFrequency = wd.isFront ? this.baseSuspFreq : this.baseSuspFreq * 0.96;
      ws.mSuspensionSpring.mDamping = this.baseSuspDamping;
      ws.mInertia = wd.isFront ? 0.9 : 1.1;
      ws.mAngularDamping = 0.14;
      ws.mMaxSteerAngle = wd.isFront ? this.baseFrontSteerRad : 0.0;
      ws.mMaxBrakeTorque = wd.isFront ? this.baseBrakeTorqueFront : this.baseBrakeTorqueRear;
      ws.mMaxHandBrakeTorque = wd.isFront ? 0.0 : this.baseHandbrakeTorque;
      ws.mLongitudinalFriction = makeLongCurve();
      ws.mLateralFriction = makeLatCurve(wd.isFront);
      vehicleSettings.mWheels.push_back(ws);
    }

    // 5. Real Front & Rear Anti-Roll Bars (properly scaled for 60 Hz stability)
    const frontArb = new J.VehicleAntiRollBar();
    frontArb.mLeftWheel = 0;
    frontArb.mRightWheel = 1;
    frontArb.mStiffness = this.baseAntiRollFront;
    vehicleSettings.mAntiRollBars.push_back(frontArb);

    const rearArb = new J.VehicleAntiRollBar();
    rearArb.mLeftWheel = 2;
    rearArb.mRightWheel = 3;
    rearArb.mStiffness = this.baseAntiRollRear;
    vehicleSettings.mAntiRollBars.push_back(rearArb);

    // 6. WheeledVehicleControllerSettings: Engine + Transmission + Differentials
    const ctrlSettings = new J.WheeledVehicleControllerSettings();
    const eng = getEngineParams(spec);
    this.baseEngineInertia = eng.inertia;
    this.baseEngineAngularDamping = eng.angularDamping;
    this.baseShiftUpRpm = eng.shiftUpRpm;
    this.baseShiftDownRpm = eng.shiftDownRpm;
    ctrlSettings.mEngine.mMinRPM = eng.minRpm;
    ctrlSettings.mEngine.mMaxRPM = eng.maxRpm;
    ctrlSettings.mEngine.mMaxTorque = eng.maxTorqueNm;
    ctrlSettings.mEngine.mInertia = eng.inertia;
    ctrlSettings.mEngine.mAngularDamping = eng.angularDamping;
    ctrlSettings.mEngine.mNormalizedTorque.Clear();
    ctrlSettings.mEngine.mNormalizedTorque.Reserve(eng.torquePoints.length);
    for (const [rx, ty] of eng.torquePoints) {
      ctrlSettings.mEngine.mNormalizedTorque.AddPoint(rx, ty);
    }
    ctrlSettings.mEngine.mNormalizedTorque.Sort();

    // Fast, crisp transmission
    ctrlSettings.mTransmission.mMode = J.ETransmissionMode_Auto;
    ctrlSettings.mTransmission.mGearRatios.clear();
    for (const r of spec.gearRatios) {
      ctrlSettings.mTransmission.mGearRatios.push_back(r);
    }
    ctrlSettings.mTransmission.mReverseGearRatios.clear();
    ctrlSettings.mTransmission.mReverseGearRatios.push_back(-3.1);
    ctrlSettings.mTransmission.mSwitchTime = this.baseSwitchTime;
    ctrlSettings.mTransmission.mSwitchLatency = 0.02;
    ctrlSettings.mTransmission.mClutchReleaseTime = this.baseClutchReleaseTime;
    ctrlSettings.mTransmission.mClutchStrength = this.baseClutchStrength;
    ctrlSettings.mTransmission.mShiftUpRPM = eng.shiftUpRpm;
    ctrlSettings.mTransmission.mShiftDownRPM = eng.shiftDownRpm;

    // Torque-biased AWD differentials so launches & corners match arcade/sim-cade expectations
    // while keeping each car's distinct balance (rear-biased muscle/sport, front-biased hatch, balanced AWD).
    ctrlSettings.mDifferentials.clear();
    const frontSplit =
      this.drivetrain === 'fwd' ? 0.65 : this.drivetrain === 'awd' ? 0.42 : 0.30;
    this.baseFrontSplit = frontSplit;

    const fDiff = new J.VehicleDifferentialSettings();
    fDiff.mLeftWheel = 0;
    fDiff.mRightWheel = 1;
    fDiff.mDifferentialRatio = spec.finalDrive;
    fDiff.mLeftRightSplit = 0.5;
    fDiff.mLimitedSlipRatio = 1.4;
    fDiff.mEngineTorqueRatio = frontSplit;
    ctrlSettings.mDifferentials.push_back(fDiff);

    const rDiff = new J.VehicleDifferentialSettings();
    rDiff.mLeftWheel = 2;
    rDiff.mRightWheel = 3;
    rDiff.mDifferentialRatio = spec.finalDrive;
    rDiff.mLeftRightSplit = 0.5;
    rDiff.mLimitedSlipRatio = this.baseLimitedSlipRatio;
    rDiff.mEngineTorqueRatio = 1.0 - frontSplit;
    ctrlSettings.mDifferentials.push_back(rDiff);
    ctrlSettings.mDifferentialLimitedSlipRatio = this.baseLimitedSlipRatio;

    vehicleSettings.mController = ctrlSettings;

    // 7. Create VehicleConstraint + swept-cylinder collision tester + per-wheel friction callback
    this.constraint = new J.VehicleConstraint(this.carBody, vehicleSettings);
    this.tester = new J.VehicleCollisionTesterCastCylinder(LAYER_MOVING, 0.05);
    this.constraint.SetVehicleCollisionTester(this.tester);

    try {
      const cb = new J.VehicleConstraintCallbacksJS();
      cb.GetCombinedFriction = (
        wheelIdx: number,
        frictionDir: number,
        tireFriction: number,
      ): number => {
        const idx = clamp(wheelIdx, 0, 3);
        // frictionDir: 0 = longitudinal, 1 = lateral
        const bias = frictionDir === 1 ? this.wheelLatGripBias[idx] : this.wheelLongGripBias[idx];
        return tireFriction * this.wheelFrictionMult[idx] * bias;
      };
      cb.OnPreStepCallback = () => {};
      cb.OnPostCollideCallback = () => {};
      cb.OnPostStepCallback = () => {};
      cb.SetVehicleConstraint(this.constraint);
      this.callbacks = cb;
    } catch {
      this.callbacks = null;
    }

    this.physicsSystem.AddConstraint(this.constraint);
    this.stepListener = new J.VehicleConstraintStepListener(this.constraint);
    this.physicsSystem.AddStepListener(this.stepListener);
    this.controller = J.castObject(this.constraint.GetController(), J.WheeledVehicleController);
    this.physicsSystem.OptimizeBroadPhase();
  }

  public syncPoseAndVelocity(
    posX: number,
    avgGroundY: number,
    posZ: number,
    yaw: number,
    speed: number,
    latVel: number,
    yawRate: number,
  ): void {
    if (this.disposed) return;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const targetBodyY = avgGroundY + this.wheelRadiusAvg + this.currentWheelEqLen - this.wheelAttachY;

    this.tmpRVec3.Set(posX, avgGroundY - ROAD_SLAB_HALF_H, posZ);
    this.tmpQuat.Set(0, 0, 0, 1);
    this.bodyInterface.SetPositionAndRotation(
      this.roadSlabId,
      this.tmpRVec3,
      this.tmpQuat,
      this.J.EActivation_DontActivate,
    );

    this.tmpRVec3.Set(posX, targetBodyY, posZ);
    this.tmpQuat.Set(0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5));
    this.bodyInterface.SetPositionAndRotation(
      this.carBodyId,
      this.tmpRVec3,
      this.tmpQuat,
      this.J.EActivation_Activate,
    );

    const vx = sinY * speed + cosY * latVel;
    const vz = cosY * speed - sinY * latVel;
    this.tmpVec3A.Set(vx, 0, vz);
    this.tmpVec3B.Set(0, yawRate, 0);
    this.bodyInterface.SetLinearVelocity(this.carBodyId, this.tmpVec3A);
    this.bodyInterface.SetAngularVelocity(this.carBodyId, this.tmpVec3B);

    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.lastYaw = yaw;
    this.initializedPose = true;
  }

  /**
   * Called only on real external collisions/wall-grazes/prop impacts/perimeter clamps,
   * never every frame, so Jolt's native suspension/pitch/roll/wheel solver runs undisturbed.
   */
  public syncExternalVelocities(speed: number, latVel: number, yawRate: number, yaw: number): void {
    if (this.disposed || !this.initializedPose) return;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const curLv = this.bodyInterface.GetLinearVelocity(this.carBodyId);
    const curAv = this.bodyInterface.GetAngularVelocity(this.carBodyId);
    const vx = sinY * speed + cosY * latVel;
    const vz = cosY * speed - sinY * latVel;
    this.tmpVec3A.Set(vx, clamp(curLv.GetY(), -4, 4), vz);
    this.tmpVec3B.Set(clamp(curAv.GetX(), -1.2, 1.2), yawRate, clamp(curAv.GetZ(), -1.2, 1.2));
    this.bodyInterface.SetLinearVelocity(this.carBodyId, this.tmpVec3A);
    this.bodyInterface.SetAngularVelocity(this.carBodyId, this.tmpVec3B);
    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.lastYaw = yaw;
  }

  public reset(posX = 0, avgGroundY = 0, posZ = 0, yaw = 0): void {
    if (this.disposed) return;
    this.syncPoseAndVelocity(posX, avgGroundY, posZ, yaw, 0, 0, 0);
    const tx = this.controller.GetTransmission();
    tx.Set(1, 1.0);
    this.controller.GetEngine().SetCurrentRPM(this.controller.GetEngine().mMinRPM);
    this.controller.SetDriverInput(0, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const w = this.constraint.GetWheel(i);
      w.SetAngularVelocity(0);
      w.SetSteerAngle(0);
    }
    this.steerState = 0;
    this.tcsFactor = 1.0;
    this.wheelOmegaOut.fill(0);
    this.wheelTravelOut.fill(0);
    this.wheelLongSlipOut.fill(0);
    this.wheelLatSlipOut.fill(0);
    this.wheelContactOut.fill(true);
  }

  public step(params: JoltStepParams): JoltStepResult {
    const dt = Math.max(1 / 240, Math.min(0.05, params.dt));
    const J = this.J;
    const sinY = Math.sin(params.yaw);
    const cosY = Math.cos(params.yaw);

    if (!this.initializedPose) {
      this.syncPoseAndVelocity(params.posX, params.avgGroundY, params.posZ, params.yaw, 0, 0, 0);
    }

    // 1. Update live tuning parameters on Jolt's real VehicleConstraint only when changed
    // Read ONLY Jolt's own native solver parameters (strict engine isolation)
    const tune = params.tuning;
    const nat = params.nativeParams;
    const dampingScale = clamp(nat?.springDampingScale ?? 1.0, 0.5, 1.8);
    const rideHeightScale = clamp(nat?.joltRideHeightScale ?? 1.0, 0.7, 1.4);
    const arbFrontScale = clamp(nat?.antiRollFrontScale ?? 1.0, 0.4, 2.0);
    const arbRearScale = clamp(nat?.antiRollRearScale ?? 1.0, 0.4, 2.0);
    const clutchScale = clamp(nat?.clutchStrengthScale ?? 1.0, 0.5, 1.8);
    const lsdScale = clamp(nat?.limitedSlipRatioScale ?? 1.0, 0.7, 1.8);
    const maxTiltScale = clamp(nat?.maxPitchRollScale ?? 1.0, 0.5, 1.8);
    const frontGripScale = clamp(nat?.joltFrontGripScale ?? 1.0, 0.7, 1.3);
    const rearGripScale = clamp(nat?.joltRearGripScale ?? 1.0, 0.7, 1.3);
    const longGripScale = clamp(nat?.joltLongGripScale ?? 1.0, 0.6, 1.5);
    const driveBiasOffset = clamp(nat?.joltDriveBiasOffset ?? 0.0, -0.35, 0.35);
    const brakeBiasFront = clamp(nat?.joltBrakeBiasFront ?? 0.67, 0.4, 0.9);
    const engInertiaScale = clamp(nat?.joltEngineInertiaScale ?? 1.0, 0.4, 2.2);
    const engDampingScale = clamp(nat?.joltEngineDampingScale ?? 1.0, 0.3, 2.5);
    const shiftTimeScale = clamp(nat?.joltShiftTimeScale ?? 1.0, 0.3, 2.5);
    const shiftUpScale = clamp(nat?.joltShiftUpRpmScale ?? 1.0, 0.75, 1.15);
    const shiftDownScale = clamp(nat?.joltShiftDownRpmScale ?? 1.0, 0.7, 1.25);
    const tcsStrengthScale = clamp(nat?.joltTcsStrengthScale ?? 1.0, 0.0, 2.0);
    const aeroDragScale = clamp(nat?.joltAeroDragScale ?? 1.0, 0.5, 1.8);
    const downforceScale = clamp(nat?.joltDownforceScale ?? 1.0, 0.4, 2.0);
    const linDampScale = clamp(nat?.joltLinearDampingScale ?? 1.0, 0.0, 4.0);
    const angDampScale = clamp(nat?.joltAngularDampingScale ?? 1.0, 0.2, 2.5);
    const velSteps = Math.round(clamp(nat?.joltVelocitySteps ?? 10, 4, 24));
    const posSteps = Math.round(clamp(nat?.joltPositionSteps ?? 2, 1, 8));

    // All 18 general handling keys active on Jolt
    const counterSteerAssist = clamp(tune.counterSteerAssist, 0.0, 2.0);
    const maxDriftAngleScale = clamp(tune.maxDriftAngleScale, 0.5, 2.0);
    // tune.topSpeedScale is applied upstream via params.speedLimitMps
    const launchSpinScale = clamp(tune.launchWheelspinScale, 0.2, 2.0);
    const trailBrakeTurnIn = clamp(tune.trailBrakeTurnIn, 0.2, 2.0);

    const suspChanged = Math.abs(tune.suspensionStiffnessScale - this.lastSuspScale) > 0.01;
    if (suspChanged) {
      this.lastSuspScale = tune.suspensionStiffnessScale;
      const fScale = Math.sqrt(clamp(tune.suspensionStiffnessScale, 0.7, 1.4));
      for (let i = 0; i < 4; i++) {
        const ws = this.constraint.GetWheel(i).GetSettings();
        ws.mSuspensionSpring.mFrequency = (i < 2 ? this.baseSuspFreq : this.baseSuspFreq * 0.96) * fScale;
      }
    }
    if (Math.abs(dampingScale - this.lastDampingScale) > 0.01) {
      this.lastDampingScale = dampingScale;
      const nextDamp = clamp(this.baseSuspDamping * dampingScale, 0.25, 1.35);
      for (let i = 0; i < 4; i++) {
        const ws = this.constraint.GetWheel(i).GetSettings();
        ws.mSuspensionSpring.mDamping = nextDamp;
      }
    }
    if (Math.abs(rideHeightScale - this.lastRideHeightScale) > 0.005) {
      this.lastRideHeightScale = rideHeightScale;
      const nextMaxLen = Math.max(0.14, this.baseSuspMaxLen * rideHeightScale);
      this.currentWheelEqLen = Math.max(0.08, nextMaxLen - this.baseSuspExpectedSag);
      for (let i = 0; i < 4; i++) {
        const ws = this.constraint.GetWheel(i).GetSettings();
        ws.mSuspensionMaxLength = nextMaxLen;
      }
    }
    if (
      Math.abs(tune.weightTransferScale - this.lastWeightScale) > 0.01 ||
      suspChanged ||
      Math.abs(arbFrontScale - this.lastArbFrontScale) > 0.01 ||
      Math.abs(arbRearScale - this.lastArbRearScale) > 0.01
    ) {
      this.lastWeightScale = tune.weightTransferScale;
      this.lastArbFrontScale = arbFrontScale;
      this.lastArbRearScale = arbRearScale;
      const arbScale = clamp(tune.suspensionStiffnessScale / Math.max(0.55, tune.weightTransferScale), 0.65, 1.55);
      const arbs = this.constraint.GetAntiRollBars();
      arbs.at(0).mStiffness = clamp(this.baseAntiRollFront * arbScale * arbFrontScale, 350, 3400);
      arbs.at(1).mStiffness = clamp(this.baseAntiRollRear * arbScale * arbRearScale, 350, 3200);
    }
    if (Math.abs(maxTiltScale - this.lastMaxTiltScale) > 0.01) {
      this.lastMaxTiltScale = maxTiltScale;
      this.constraint.SetMaxPitchRollAngle(clamp(this.baseMaxPitchRollAngle * maxTiltScale, 0.14, 0.62));
    }
    if (Math.abs(lsdScale - this.lastLsdScale) > 0.01) {
      this.lastLsdScale = lsdScale;
      const targetLsd = clamp(this.baseLimitedSlipRatio * lsdScale, 1.05, 3.2);
      this.controller.SetDifferentialLimitedSlipRatio(targetLsd);
      const diffs = this.controller.GetDifferentials();
      for (let i = 0; i < diffs.size(); i++) {
        diffs.at(i).mLimitedSlipRatio = targetLsd;
      }
    }
    if (Math.abs(driveBiasOffset - this.lastDriveBiasOffset) > 0.005) {
      this.lastDriveBiasOffset = driveBiasOffset;
      const targetFront = clamp(this.baseFrontSplit + driveBiasOffset, 0.0, 1.0);
      const diffs = this.controller.GetDifferentials();
      if (diffs.size() >= 2) {
        diffs.at(0).mEngineTorqueRatio = targetFront;
        diffs.at(1).mEngineTorqueRatio = 1.0 - targetFront;
      }
    }
    if (
      Math.abs(tune.brakeForceScale - this.lastBrakeScale) > 0.01 ||
      Math.abs(brakeBiasFront - this.lastBrakeBiasFront) > 0.005
    ) {
      this.lastBrakeScale = tune.brakeForceScale;
      this.lastBrakeBiasFront = brakeBiasFront;
      const fBrake = this.totalBaseBrakeTorque * brakeBiasFront * tune.brakeForceScale;
      const rBrake = this.totalBaseBrakeTorque * (1.0 - brakeBiasFront) * tune.brakeForceScale;
      for (let i = 0; i < 4; i++) {
        const ws = J.castObject(this.constraint.GetWheel(i).GetSettings(), J.WheelSettingsWV);
        ws.mMaxBrakeTorque = i < 2 ? fBrake : rBrake;
      }
    }
    if (Math.abs(tune.handbrakePowerScale - this.lastHbScale) > 0.01) {
      this.lastHbScale = tune.handbrakePowerScale;
      for (let i = 2; i < 4; i++) {
        const ws = J.castObject(this.constraint.GetWheel(i).GetSettings(), J.WheelSettingsWV);
        ws.mMaxHandBrakeTorque = this.baseHandbrakeTorque * tune.handbrakePowerScale;
      }
    }
    if (Math.abs(linDampScale - this.lastLinDampScale) > 0.005) {
      this.lastLinDampScale = linDampScale;
      this.carBody.GetMotionProperties().SetLinearDamping(this.baseLinearDamping * linDampScale);
    }
    if (Math.abs(angDampScale - this.lastAngDampScale) > 0.005) {
      this.lastAngDampScale = angDampScale;
      this.carBody.GetMotionProperties().SetAngularDamping(this.baseAngularDamping * angDampScale);
    }
    if (velSteps !== this.lastVelSteps || posSteps !== this.lastPosSteps) {
      this.lastVelSteps = velSteps;
      this.lastPosSteps = posSteps;
      const ps = this.physicsSystem.GetPhysicsSettings();
      ps.mNumVelocitySteps = velSteps;
      ps.mNumPositionSteps = posSteps;
      this.physicsSystem.SetPhysicsSettings(ps);
    }

    // 2. Sync engine, transmission mode (Auto / Manual), shift timings & native clutch strength
    const engLive = this.controller.GetEngine();
    if (Math.abs(engInertiaScale - this.lastEngInertiaScale) > 0.005) {
      this.lastEngInertiaScale = engInertiaScale;
      engLive.mInertia = clamp(this.baseEngineInertia * engInertiaScale, 0.1, 1.2);
    }
    if (Math.abs(engDampingScale - this.lastEngDampingScale) > 0.005) {
      this.lastEngDampingScale = engDampingScale;
      engLive.mAngularDamping = clamp(this.baseEngineAngularDamping * engDampingScale, 0.04, 1.0);
    }
    const tx = this.controller.GetTransmission();
    if (Math.abs(clutchScale - this.lastClutchScale) > 0.01) {
      this.lastClutchScale = clutchScale;
      tx.mClutchStrength = clamp(this.baseClutchStrength * clutchScale, 25, 180);
    }
    if (Math.abs(shiftTimeScale - this.lastShiftTimeScale) > 0.005) {
      this.lastShiftTimeScale = shiftTimeScale;
      tx.mSwitchTime = clamp(this.baseSwitchTime * shiftTimeScale, 0.015, 0.35);
      tx.mClutchReleaseTime = clamp(this.baseClutchReleaseTime * shiftTimeScale, 0.01, 0.25);
    }
    if (Math.abs(shiftUpScale - this.lastShiftUpRpmScale) > 0.005) {
      this.lastShiftUpRpmScale = shiftUpScale;
      tx.mShiftUpRPM = clamp(this.baseShiftUpRpm * shiftUpScale, engLive.mMinRPM + 1500, engLive.mMaxRPM * 0.99);
    }
    if (Math.abs(shiftDownScale - this.lastShiftDownRpmScale) > 0.005) {
      this.lastShiftDownRpmScale = shiftDownScale;
      tx.mShiftDownRPM = clamp(this.baseShiftDownRpm * shiftDownScale, engLive.mMinRPM + 400, tx.mShiftUpRPM - 800);
    }
    if (params.transmissionMode !== this.lastTransmissionMode) {
      this.lastTransmissionMode = params.transmissionMode;
      tx.mMode =
        params.transmissionMode === 'manual' ? J.ETransmissionMode_Manual : J.ETransmissionMode_Auto;
    }
    if (params.transmissionMode === 'manual') {
      const targetG = clamp(params.requestedGear, -1, this.spec.gearRatios.length);
      if (tx.GetCurrentGear() !== targetG) {
        tx.Set(targetG, targetG === 0 ? 0 : 1.0);
      }
    }

    // 3. Per-wheel friction multipliers (off-road + drive mode + trail-braking + handling tuning + native Jolt bias)
    const isDrift = params.driveMode === 'drift' && !this.isNpc;
    const isSport = params.driveMode === 'sport';
    const modeGrip = isDrift ? 0.96 : isSport ? 1.08 : 1.02;
    const rearDriftBias = isDrift
      ? clamp(0.76 / Math.max(0.55, tune.driftSlideScale), 0.56, 0.88)
      : 1.0;
    const trailBrakeActive = params.brake > 0.1 && Math.abs(this.steerState) > 0.08 && Math.abs(this.lastSpeed) > 4.0;
    const tbFrontBoost = trailBrakeActive
      ? clamp(1.0 + 0.14 * (trailBrakeTurnIn - 1.0) * params.brake, 0.86, 1.24)
      : 1.0;
    const tbRearLoosen = trailBrakeActive
      ? clamp(1.0 - 0.12 * (trailBrakeTurnIn - 1.0) * params.brake, 0.76, 1.12)
      : 1.0;
    const turnScale = this.isNpc ? 1.0 : 0.72;
    const baseGrip = clamp(0.95 + (tune.lateralGripScale - 1.0) * 0.45, 0.78, 1.32) * modeGrip * turnScale;
    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const off = clamp(params.wheels[i].offRoadBlend, 0, 1);
      const offMult = 1.0 - off * (1.0 - clamp(this.spec.offRoadRetention * tune.offRoadGripScale, 0.52, 0.98));
      this.wheelFrictionMult[i] = baseGrip * offMult;
      this.wheelLatGripBias[i] = isFront
        ? frontGripScale * tbFrontBoost
        : rearDriftBias * rearGripScale * tbRearLoosen;
      this.wheelLongGripBias[i] = longGripScale;
    }

    // 4. Compute exact road surface normal from 4 wheel corners & position the single wide road slab
    const w0 = params.wheels[0];
    const w1 = params.wheels[1];
    const w2 = params.wheels[2];
    const w3 = params.wheels[3];
    const fwdDx = ((w0.worldX + w1.worldX) - (w2.worldX + w3.worldX)) * 0.5;
    const fwdDy = ((w0.groundY + w1.groundY) - (w2.groundY + w3.groundY)) * 0.5;
    const fwdDz = ((w0.worldZ + w1.worldZ) - (w2.worldZ + w3.worldZ)) * 0.5;
    const leftDx = ((w0.worldX + w2.worldX) - (w1.worldX + w3.worldX)) * 0.5;
    const leftDy = ((w0.groundY + w2.groundY) - (w1.groundY + w3.groundY)) * 0.5;
    const leftDz = ((w0.worldZ + w2.worldZ) - (w1.worldZ + w3.worldZ)) * 0.5;

    let nx = fwdDy * leftDz - fwdDz * leftDy;
    let ny = fwdDz * leftDx - fwdDx * leftDz;
    let nz = fwdDx * leftDy - fwdDy * leftDx;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-5) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    const fDotN = sinY * nx + cosY * nz;
    let fx = sinY - nx * fDotN;
    let fy = -ny * fDotN;
    let fz = cosY - nz * fDotN;
    const fLen = Math.hypot(fx, fy, fz) || 1;
    fx /= fLen;
    fy /= fLen;
    fz /= fLen;
    const lx = ny * fz - nz * fy;
    const ly = nz * fx - nx * fz;
    const lz = nx * fy - ny * fx;
    const [pqx, pqy, pqz, pqw] = quatFromBasis(lx, ly, lz, nx, ny, nz, fx, fy, fz);
    this.tmpQuat.Set(pqx, pqy, pqz, pqw);

    const slabX = params.posX - nx * ROAD_SLAB_HALF_H;
    const slabY = params.avgGroundY - ny * ROAD_SLAB_HALF_H;
    const slabZ = params.posZ - nz * ROAD_SLAB_HALF_H;
    this.tmpRVec3.Set(slabX, slabY, slabZ);
    this.bodyInterface.SetPositionAndRotation(
      this.roadSlabId,
      this.tmpRVec3,
      this.tmpQuat,
      J.EActivation_DontActivate,
    );

    // 5. Re-sync chassis position ONLY when Havok pushed it (wall collision / teleport) or height drifted
    const curPos = this.bodyInterface.GetPosition(this.carBodyId);
    const dx = params.posX - curPos.GetX();
    const dz = params.posZ - curPos.GetZ();
    const xzDrift = Math.hypot(dx, dz);
    const minY = params.avgGroundY + this.wheelRadiusAvg - 0.1;
    const maxY = params.avgGroundY + this.wheelRadiusAvg + this.currentWheelEqLen + 1.4;
    if (xzDrift > 0.04 || curPos.GetY() < minY || curPos.GetY() > maxY) {
      const targetY = clamp(curPos.GetY(), minY, maxY);
      this.tmpRVec3.Set(params.posX, targetY, params.posZ);
      const curRot = this.bodyInterface.GetRotation(this.carBodyId);
      this.bodyInterface.SetPositionAndRotation(
        this.carBodyId,
        this.tmpRVec3,
        curRot,
        J.EActivation_Activate,
      );
    }

    // 6. Progressive smoothing + physical speed-sensitive steering lock (prevents high-speed snaps/rollovers)
    const rawSteer = clamp(params.steerInput, -1, 1);
    const curLv = this.bodyInterface.GetLinearVelocity(this.carBodyId);
    const curAv = this.bodyInterface.GetAngularVelocity(this.carBodyId);
    const curFwdSpd = curLv.GetX() * sinY + curLv.GetZ() * cosY;
    const curLatVel = curLv.GetX() * cosY - curLv.GetZ() * sinY;
    const curVSq = curFwdSpd * curFwdSpd;

    const isCounterSteering =
      Math.abs(curFwdSpd) > 3.5 && Math.abs(curLatVel) > 1.2 && rawSteer * curLatVel > 0.05;
    const csRateBoost = isCounterSteering ? clamp(1.0 + 0.35 * (counterSteerAssist - 1.0), 0.6, 1.7) : 1.0;
    const linW = clamp(tune.steerLinearity, 0.15, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linW * Math.abs(rawSteer) + (1 - linW) * rawSteer * rawSteer);
    const steerRate =
      (Math.abs(rawSteer) < 0.05 ? 16.0 : 12.5) *
      clamp(tune.steerSpeedScale, 0.6, 1.6) *
      csRateBoost;
    this.steerState = damp(this.steerState, shapedSteer, steerRate, dt);

    const absSpd = Math.abs(this.lastSpeed);
    const vSq = absSpd * absSpd;
    const targetLatAccel =
      (isDrift ? 19.5 : isSport ? 17.5 : 16.5) * turnScale * clamp(tune.highSpeedSteerAuthority, 0.65, 1.35);
    const lockCapRad =
      absSpd > 5.0 && this.lastSpeed >= -0.5
        ? Math.min(
            this.baseFrontSteerRad,
            Math.atan2(this.spec.wheelbase * targetLatAccel, Math.max(1.0, vSq)) +
              (isDrift ? 0.075 : isSport ? 0.036 : 0.028) * turnScale +
              (params.handbrake ? 0.11 : 0.0),
          )
        : this.baseFrontSteerRad;
    const csAngleBoost = isCounterSteering
      ? clamp(1.0 + 0.12 * (counterSteerAssist - 1.0), 0.85, 1.22)
      : 1.0;
    const maxSteerNorm = clamp(
      (lockCapRad / this.baseFrontSteerRad) * tune.steerAngleScale * turnScale * csAngleBoost,
      0.06,
      1.0,
    );
    const rightInput = -clamp(this.steerState * maxSteerNorm, -1, 1); // Jolt: +1 = right, -1 = left

    // 7. Driver throttle/brake/reverse + real Traction Control (TCS)
    let forwardInput = params.throttle;
    let brakeInput = params.brake;
    const handbrakeInput = params.handbrake ? 1.0 : 0.0;

    if (params.transmissionMode === 'auto') {
      if (params.brake > 0.04 && params.throttle < 0.04 && this.lastSpeed <= 0.6) {
        forwardInput = -params.brake;
        brakeInput = 0;
      } else if (params.throttle > 0.04 && this.lastSpeed < -0.6) {
        forwardInput = 0;
        brakeInput = params.throttle;
      }
    }

    if (forwardInput > 0.05 && !params.handbrake && tcsStrengthScale > 0.01) {
      let maxDrivenSlip = 0;
      for (let i = 0; i < 4; i++) {
        const w = J.castObject(this.constraint.GetWheel(i), J.WheelWV);
        if (w.HasContact()) {
          maxDrivenSlip = Math.max(maxDrivenSlip, Math.abs(w.mLongitudinalSlip));
        }
      }
      const launchWindow = absSpd < 14.0 ? 1.0 + (launchSpinScale - 1.0) * 0.45 * (1.0 - absSpd / 14.0) : 1.0;
      const tcsThreshold = (isDrift ? 0.48 : 0.25) * clamp(launchWindow, 0.55, 1.75);
      if (absSpd > 0.3 && maxDrivenSlip > tcsThreshold) {
        const minFactor = clamp(isDrift ? 0.7 : 0.55 - 0.1 * (tcsStrengthScale - 1.0), 0.32, 0.9);
        this.tcsFactor = Math.max(
          minFactor,
          1.0 - (maxDrivenSlip - tcsThreshold) * 0.65 * tcsStrengthScale,
        );
      } else {
        this.tcsFactor = Math.min(1.0, this.tcsFactor + dt * 12.0);
      }
      forwardInput *= this.tcsFactor;
    } else {
      this.tcsFactor = 1.0;
    }

    const effectiveSpeedLimit = params.speedLimitMps;
    if (this.lastSpeed > effectiveSpeedLimit * 0.99 && forwardInput > 0) {
      forwardInput *= clamp((effectiveSpeedLimit - this.lastSpeed) / 1.5, 0, 1);
    }
    const torqueBias = clamp(tune.engineTorqueScale, 0.6, 1.5);
    const launchBoost =
      absSpd < 12.0 && forwardInput > 0.2
        ? clamp(1.0 + (launchSpinScale - 1.0) * 0.16 * (1.0 - absSpd / 12.0), 0.84, 1.2)
        : 1.0;
    const fwdCmd = clamp(forwardInput * torqueBias * launchBoost, -1, 1);

    this.controller.SetDriverInput(fwdCmd, rightInput, brakeInput, handbrakeInput);

    // 8. Aero drag, downforce & real Electronic Stability Control (ESC)
    if (curVSq > 1.0) {
      const dragScale = (1.0 - clamp(params.draftFactor, 0, 0.6) * 0.35) * aeroDragScale;
      const aeroDrag = 0.26 * curVSq * dragScale;
      const downforce = (this.spec.id === 'baja_buggy' ? 0.9 : 2.0) * curVSq * downforceScale;
      const dirSign = curFwdSpd >= 0 ? -1 : 1;
      this.tmpVec3A.Set(sinY * aeroDrag * dirSign, -downforce, cosY * aeroDrag * dirSign);
      this.bodyInterface.AddForce(this.carBodyId, this.tmpVec3A, J.EActivation_Activate);
    }

    // Restoring ESC torque prevents snap spinouts while leaving Drift mode playful & controllable
    if (!params.handbrake && Math.abs(curFwdSpd) > 6.5) {
      const escGain = (isDrift ? 0.42 : isSport ? 0.95 : 1.0) * clamp(tune.stabilityControl, 0.15, 1.5);
      const steerWheelRad = -rightInput * this.baseFrontSteerRad;
      const desiredYaw = clamp((curFwdSpd * Math.tan(steerWheelRad)) / this.spec.wheelbase, -1.65, 1.65);
      const excessYaw = curAv.GetY() - desiredYaw;
      let escTorqueY = 0;
      if (Math.abs(excessYaw) > 0.12) {
        escTorqueY -= excessYaw * this.spec.mass * 3.5 * escGain;
      }
      const slipRad = Math.atan2(curLatVel, Math.max(2.0, Math.abs(curFwdSpd)));
      const slipDeg = Math.abs((slipRad * 180) / Math.PI);
      const slipStartDeg = (isDrift ? 18.0 : 6.0) * maxDriftAngleScale;
      if (slipDeg > slipStartDeg) {
        // +lat (sliding left, +slipRad) -> rotate nose left (+Y) to realign heading with velocity vector
        const csBonus = isCounterSteering ? clamp(1.0 + 0.35 * (counterSteerAssist - 1.0), 0.7, 1.45) : 1.0;
        escTorqueY +=
          Math.sign(slipRad) *
          clamp((slipDeg - slipStartDeg) / 12.0, 0, 1) *
          this.spec.mass *
          5.2 *
          escGain *
          csBonus;
      }
      if (Math.abs(escTorqueY) > 1.0) {
        this.tmpVec3B.Set(0, escTorqueY, 0);
        this.bodyInterface.AddTorque(this.carBodyId, this.tmpVec3B, J.EActivation_Activate);
      }
    }

    // 9. Step Jolt Physics (sub-stepped when dt > 22ms for stable suspension integration)
    const steps = dt > 0.022 ? 2 : 1;
    const subDt = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.joltInterface.Step(subDt, 1);
    }

    // 10. Read back real Jolt vehicle state, engine RPM, gear, clutch, suspension, wheel slip
    const postLv = this.bodyInterface.GetLinearVelocity(this.carBodyId);
    const postAv = this.bodyInterface.GetAngularVelocity(this.carBodyId);
    const postRot = this.bodyInterface.GetRotation(this.carBodyId);
    const postPos = this.bodyInterface.GetPosition(this.carBodyId);

    const qx = postRot.GetX();
    const qy = postRot.GetY();
    const qz = postRot.GetZ();
    const qw = postRot.GetW();
    const bfX = 2 * (qx * qz + qw * qy);
    const bfY = 2 * (qy * qz - qw * qx);
    const bfZ = 1 - 2 * (qx * qx + qy * qy);
    const blY = 2 * (qx * qy + qw * qz);

    const joltYaw = Math.atan2(bfX, bfZ);
    const sinJY = Math.sin(joltYaw);
    const cosJY = Math.cos(joltYaw);
    const rawSpeed = postLv.GetX() * sinJY + postLv.GetZ() * cosJY;
    const rawLatVel = postLv.GetX() * cosJY - postLv.GetZ() * sinJY;
    const speed = clamp(rawSpeed, -params.maxReverseSpeedMps, params.speedLimitMps);
    const latVel = clamp(rawLatVel, -38, 38);
    const yawRate = clamp(postAv.GetY(), -4.0, 4.0);

    const longAccel = (speed - this.lastSpeed) / dt;
    const latAccel = (latVel - this.lastLatVel) / dt;
    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.lastYaw = joltYaw;

    const eng = this.controller.GetEngine();
    const joltRpm = params.revBlip
      ? Math.max(eng.GetCurrentRPM(), eng.mMinRPM + 4200)
      : clamp(eng.GetCurrentRPM(), eng.mMinRPM, eng.mMaxRPM);
    const joltGear = tx.GetCurrentGear();

    let maxLongSlip = 0;
    let frontLatSlip = 0;
    let rearLatSlip = 0;
    let drivenSpin = 0;
    let brakeLockSum = 0;
    let travelSum = 0;

    for (let i = 0; i < 4; i++) {
      const w = J.castObject(this.constraint.GetWheel(i), J.WheelWV);
      const omega = w.GetAngularVelocity();
      const sLen = w.GetSuspensionLength();
      const travel = clamp(this.currentWheelEqLen - sLen, -0.18, 0.22);
      const hasContact = w.HasContact();
      const lSlip = hasContact ? Math.abs(w.mLongitudinalSlip) : 0;
      const latSlip = hasContact ? Math.abs(w.mLateralSlip) : 0;

      this.wheelOmegaOut[i] = Number.isFinite(omega) ? omega : 0;
      this.wheelTravelOut[i] = Number.isFinite(travel) ? travel : 0;
      this.wheelLongSlipOut[i] = clamp(lSlip, 0, 2);
      this.wheelLatSlipOut[i] = clamp(latSlip, 0, 2);
      this.wheelContactOut[i] = hasContact;

      travelSum += this.wheelTravelOut[i];
      if (lSlip > maxLongSlip) maxLongSlip = lSlip;
      if (i < 2) {
        frontLatSlip = Math.max(frontLatSlip, latSlip);
      } else {
        rearLatSlip = Math.max(rearLatSlip, latSlip);
      }
      if (params.throttle > 0.15 && i >= 2) {
        drivenSpin = Math.max(drivenSpin, lSlip);
      }
      if (params.brake > 0.3 && Math.abs(speed) > 3.5 && Math.abs(omega) < Math.abs(speed) * 0.45) {
        brakeLockSum += 0.25;
      }
    }

    const expectedBodyY = params.avgGroundY + this.wheelRadiusAvg + this.currentWheelEqLen - this.wheelAttachY;
    const heaveOffset = clamp(postPos.GetY() - expectedBodyY, -0.16, 0.18);

    const relPitch = Math.asin(clamp(-bfY, -0.35, 0.35)) - Math.asin(clamp(-fy, -0.35, 0.35));
    const relRoll = Math.asin(clamp(blY, -0.35, 0.35)) - Math.asin(clamp(ly, -0.35, 0.35));

    const res = this.result;
    res.speed = speed;
    res.latVel = latVel;
    res.yawRate = yawRate;
    res.longAccel = clamp(longAccel, -35, 35);
    res.latAccel = clamp(latAccel, -35, 35);
    res.rpm = joltRpm;
    res.gear = joltGear;
    res.clutchFriction = tx.GetClutchFriction();
    res.isSwitchingGear = tx.IsSwitchingGear();
    res.pitchRad = clamp(relPitch, -0.12, 0.12);
    res.rollRad = clamp(relRoll, -0.14, 0.14);
    res.heaveOffset = heaveOffset + travelSum * 0.02;
    res.wheelspinSlip = clamp(drivenSpin, 0, 1);
    res.slipRatio = clamp(Math.max(maxLongSlip, drivenSpin), 0, 1);
    res.slipAngleFront = clamp(frontLatSlip * 0.25, 0, 1.0);
    res.slipAngleRear = clamp(rearLatSlip * 0.25, 0, 1.0);
    res.brakeLock = clamp(brakeLockSum, 0, 1);
    return res;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const J = this.J;
    try {
      this.physicsSystem.RemoveStepListener(this.stepListener);
      this.physicsSystem.RemoveConstraint(this.constraint);
      this.bodyInterface.RemoveBody(this.roadSlabId);
      this.bodyInterface.DestroyBody(this.roadSlabId);
      this.bodyInterface.RemoveBody(this.carBodyId);
      this.bodyInterface.DestroyBody(this.carBodyId);

      J.destroy(this.tmpVec3A);
      J.destroy(this.tmpVec3B);
      J.destroy(this.tmpRVec3);
      J.destroy(this.tmpQuat);
      J.destroy(this.stepListener);
      if (this.callbacks) J.destroy(this.callbacks);
      J.destroy(this.constraint);
      J.destroy(this.tester);
      J.destroy(this.joltInterface);
    } catch {
      // Ignore teardown errors during hot reload / rapid car switches
    }
  }
}
