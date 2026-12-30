import AmmoWasmFactory from 'ammojs-typed/wasm';
import type AmmoTypes from 'ammojs-typed/wasm';
import ammoWasmUrl from 'ammojs-typed/ammo.wasm.wasm?url';
import type {
  CarHandlingTuning,
  DriveMode,
  EngineTorqueProfile,
  TransmissionMode,
  VehicleSpec,
} from '../vehicles/vehicleSpecs';
import type { EngineNativeParams } from './vehiclePhysicsEngine';

export type AmmoModule = typeof AmmoTypes;

const ROAD_SLAB_HALF_W = 50;
const ROAD_SLAB_HALF_L = 50;
const ROAD_SLAB_HALF_H = 0.5;
const DISABLE_DEACTIVATION = 4;

let ammoPromise: Promise<AmmoModule> | null = null;
let ammoInstance: AmmoModule | null = null;
let ammoError: string | null = null;

export function getAmmoModule(): AmmoModule | null {
  return ammoInstance;
}

export function getAmmoLoadError(): string | null {
  return ammoError;
}

export function isAmmoReady(): boolean {
  return ammoInstance !== null;
}

export function ensureAmmoReady(): Promise<AmmoModule> {
  if (ammoInstance) return Promise.resolve(ammoInstance);
  if (!ammoPromise) {
    // ammo.wasm.js assigns `this.Ammo = b` in strict-mode ESM unless invoked with an object `this`.
    const factory = AmmoWasmFactory as unknown as (
      this: Record<string, unknown>,
      config?: Record<string, unknown>,
    ) => Promise<AmmoModule>;
    const config =
      typeof ammoWasmUrl === 'string' && ammoWasmUrl.length > 0
        ? { locateFile: () => ammoWasmUrl }
        : undefined;
    ammoPromise = factory
      .call({}, config)
      .then((mod) => {
        ammoInstance = mod;
        ammoError = null;
        return mod;
      })
      .catch((err) => {
        ammoError = err instanceof Error ? err.message : String(err);
        ammoPromise = null;
        throw err;
      });
  }
  return ammoPromise;
}

export interface AmmoWheelInput {
  worldX: number;
  worldZ: number;
  groundY: number;
  offRoadBlend: number;
  curbFactor: number;
}

export interface AmmoStepParams {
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
  requestedGear: number; // -1 = R, 0 = N, 1..N
  tuning: CarHandlingTuning;
  nativeParams?: EngineNativeParams;
  speedLimitMps: number;
  maxReverseSpeedMps: number;
  wheels: readonly [AmmoWheelInput, AmmoWheelInput, AmmoWheelInput, AmmoWheelInput];
}

export interface AmmoStepResult {
  speed: number;
  latVel: number;
  yawRate: number;
  longAccel: number;
  latAccel: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..N
  pitchRad: number;
  rollRad: number;
  wheelOmega: [number, number, number, number];
  wheelTravelM: [number, number, number, number];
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

/** Normalized RPM (0..1 from idle to redline) -> normalized engine torque multiplier. */
function evaluateEngineTorqueCurve(profile: EngineTorqueProfile, rpmNorm: number): number {
  const x = clamp(rpmNorm, 0, 1);
  switch (profile) {
    case 'v8_muscle': {
      // Big low-to-mid torque plateau with gentle top-end taper
      if (x < 0.25) return 0.78 + (x / 0.25) * 0.16;
      if (x < 0.65) return 0.94 + Math.sin(((x - 0.25) / 0.4) * Math.PI * 0.5) * 0.10;
      return 1.04 - ((x - 0.65) / 0.35) * 0.22;
    }
    case 'turbo_hatch': {
      // Turbo spool ramp below 35% RPM, flat midrange boost plateau, mild top taper
      if (x < 0.32) return 0.62 + (x / 0.32) * 0.34;
      if (x < 0.78) return 0.96 + Math.sin(((x - 0.32) / 0.46) * Math.PI) * 0.08;
      return 0.96 - ((x - 0.78) / 0.22) * 0.16;
    }
    case 'rally_turbo': {
      // Turbo rally four: quick spool, broad mid-range surge, strong top-end pull
      if (x < 0.28) return 0.72 + (x / 0.28) * 0.22;
      if (x < 0.82) return 0.94 + Math.sin(((x - 0.28) / 0.54) * Math.PI) * 0.12;
      return 1.06 - ((x - 0.82) / 0.18) * 0.14;
    }
    case 'baja_offroad': {
      // Broad tractable off-road torque band peaking early
      if (x < 0.22) return 0.80 + (x / 0.22) * 0.16;
      if (x < 0.60) return 0.96 + Math.sin(((x - 0.22) / 0.38) * Math.PI * 0.5) * 0.06;
      return 1.02 - ((x - 0.60) / 0.40) * 0.24;
    }
    case 'flat6_sport':
    default: {
      // High-revving naturally aspirated curve peaking high in the rev range
      if (x < 0.35) return 0.70 + (x / 0.35) * 0.18;
      if (x < 0.84) return 0.88 + ((x - 0.35) / 0.49) * 0.18;
      return 1.06 - ((x - 0.84) / 0.16) * 0.08;
    }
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
): { x: number; y: number; z: number; w: number } {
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
  return { x: qx * inv, y: qy * inv, z: qz * inv, w: qw * inv };
}

/**
 * Fully independent Ammo.js (Bullet Physics WASM) btRaycastVehicle physics engine.
 * Runs its own isolated btDiscreteDynamicsWorld without touching Arcade, Jolt, Rapier, or Cannon.
 */
export class AmmoVehiclePhysics {
  private readonly A: AmmoModule;
  private readonly spec: VehicleSpec;
  private readonly drivetrain: 'rwd' | 'fwd' | 'awd';
  private readonly isNpc: boolean;
  private readonly isOffroad: boolean;

  private readonly collisionConfig: AmmoTypes.btDefaultCollisionConfiguration;
  private readonly dispatcher: AmmoTypes.btCollisionDispatcher;
  private readonly broadphase: AmmoTypes.btDbvtBroadphase;
  private readonly solver: AmmoTypes.btSequentialImpulseConstraintSolver;
  private readonly world: AmmoTypes.btDiscreteDynamicsWorld;

  private readonly floorShape: AmmoTypes.btBoxShape;
  private readonly floorMotionState: AmmoTypes.btDefaultMotionState;
  private readonly floorBody: AmmoTypes.btRigidBody;

  private readonly chassisBoxShape: AmmoTypes.btBoxShape;
  private readonly chassisCompound: AmmoTypes.btCompoundShape;
  private readonly chassisMotionState: AmmoTypes.btDefaultMotionState;
  private readonly carBody: AmmoTypes.btRigidBody;

  private readonly tuning: AmmoTypes.btVehicleTuning;
  private readonly raycaster: AmmoTypes.btDefaultVehicleRaycaster;
  private readonly vehicle: AmmoTypes.btRaycastVehicle;

  // Reusable scratch objects (zero per-frame WASM heap allocations)
  private readonly tmpTransform: AmmoTypes.btTransform;
  private readonly tmpVec: AmmoTypes.btVector3;
  private readonly tmpTorqueVec: AmmoTypes.btVector3;
  private readonly tmpForceVec: AmmoTypes.btVector3;
  private readonly tmpRelPosVec: AmmoTypes.btVector3;
  private readonly tmpQuat: AmmoTypes.btQuaternion;
  private readonly tmpZero: AmmoTypes.btVector3;

  private readonly wheelRestLen: number;
  private readonly wheelEqLen: number;
  private readonly wheelAttachY: number;
  private readonly wheelRadiusAvg: number;
  private readonly restBodyAboveGround: number;
  private readonly baseFrontSteerRad: number;
  private readonly baseSuspStiffness: number;
  private readonly baseRollInfluence: number;
  private readonly frontArbStiffness: number;
  private readonly rearArbStiffness: number;
  private readonly frontSplit: number;
  private readonly peakEngineForce: number;
  private readonly baseBrakeFront: number;
  private readonly baseBrakeRear: number;
  private readonly totalBaseBrake: number;
  private readonly baseHandbrake: number;
  private readonly baseMaxSuspForce: number;
  private readonly baseLinearDamping = 0.015;
  private readonly baseAngularDamping = 0.14;
  private readonly wheelRadii: [number, number, number, number];
  private readonly wheelLocalX: [number, number, number, number];
  private readonly wheelLocalZ: [number, number, number, number];
  private readonly wheelMaxTravelCm: number;
  private currentRestLen: number;
  private currentEqLen: number;
  private currentRestBodyAboveGround: number;

  private lastSpeed = 0;
  private lastLatVel = 0;
  private steerState = 0;
  private brakeState = 0;
  private gear = 1;
  private rpm = 840;
  private shiftCooldown = 0;
  private shiftCutTimer = 0;
  private absPhase = 0;
  private curbDistPhase = 0;
  private readonly prevWheelCurb: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelRumbleTravel: [number, number, number, number] = [0, 0, 0, 0];
  private readonly prevWheelSkid: [number, number, number, number] = [0, 0, 0, 0];
  private lastMaxTravelScale = 1.0;
  private lastRestLengthScale = 1.0;
  private lastMaxSuspForceScale = 1.0;
  private lastLinearDampingScale = 1.0;
  private lastAngularDampingScale = 1.0;
  private lastSolverIterations = 10;
  private initializedPose = false;
  private disposed = false;

  private readonly wheelOmegaOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelTravelOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelContactOut: [boolean, boolean, boolean, boolean] = [true, true, true, true];
  private readonly result: AmmoStepResult = {
    speed: 0,
    latVel: 0,
    yawRate: 0,
    longAccel: 0,
    latAccel: 0,
    rpm: 840,
    gear: 1,
    pitchRad: 0,
    rollRad: 0,
    wheelOmega: this.wheelOmegaOut,
    wheelTravelM: this.wheelTravelOut,
    wheelHasContact: this.wheelContactOut,
    heaveOffset: 0,
    wheelspinSlip: 0,
    slipRatio: 0,
    slipAngleFront: 0,
    slipAngleRear: 0,
    brakeLock: 0,
  };

  constructor(A: AmmoModule, spec: VehicleSpec, isNpc = false) {
    this.A = A;
    this.spec = spec;
    this.drivetrain = resolveDrivetrain(spec);
    this.isNpc = isNpc;
    this.isOffroad = spec.id === 'baja_buggy';
    const isSuv = spec.id === 'urus';

    this.tmpTransform = new A.btTransform();
    this.tmpVec = new A.btVector3(0, 0, 0);
    this.tmpTorqueVec = new A.btVector3(0, 0, 0);
    this.tmpForceVec = new A.btVector3(0, 0, 0);
    this.tmpRelPosVec = new A.btVector3(0, 0, 0);
    this.tmpQuat = new A.btQuaternion(0, 0, 0, 1);
    this.tmpZero = new A.btVector3(0, 0, 0);

    // 1. Isolated Bullet physics world
    this.collisionConfig = new A.btDefaultCollisionConfiguration();
    this.dispatcher = new A.btCollisionDispatcher(this.collisionConfig);
    this.broadphase = new A.btDbvtBroadphase();
    this.solver = new A.btSequentialImpulseConstraintSolver();
    this.world = new A.btDiscreteDynamicsWorld(
      this.dispatcher,
      this.broadphase,
      this.solver,
      this.collisionConfig,
    );
    this.tmpVec.setValue(0, -9.81, 0);
    this.world.setGravity(this.tmpVec);

    // 2. Wide oriented static road slab (zero seams, tracks road surface beneath ramps)
    this.tmpVec.setValue(ROAD_SLAB_HALF_W, ROAD_SLAB_HALF_H, ROAD_SLAB_HALF_L);
    this.floorShape = new A.btBoxShape(this.tmpVec);
    this.tmpTransform.setIdentity();
    this.tmpVec.setValue(0, -ROAD_SLAB_HALF_H, 0);
    this.tmpTransform.setOrigin(this.tmpVec);
    this.floorMotionState = new A.btDefaultMotionState(this.tmpTransform);
    const floorInfo = new A.btRigidBodyConstructionInfo(
      0,
      this.floorMotionState,
      this.floorShape,
      this.tmpZero,
    );
    floorInfo.set_m_friction(0.9);
    floorInfo.set_m_restitution(0.18);
    this.floorBody = new A.btRigidBody(floorInfo);
    this.world.addRigidBody(this.floorBody);
    A.destroy(floorInfo);

    // 3. Single low-CoM chassis box shape (planted cornering & smooth body pitch/roll)
    this.wheelRadiusAvg = (spec.frontRadius + spec.rearRadius) * 0.5;
    this.wheelRestLen = this.isOffroad ? 0.48 : isSuv ? 0.38 : 0.34;
    this.baseSuspStiffness = (this.isOffroad ? 28 : isSuv ? 38 : 42) * 0.85;
    const expectedSag = (9.81 * 0.25) / this.baseSuspStiffness;
    this.wheelEqLen = Math.max(0.14, this.wheelRestLen - expectedSag);
    this.currentRestLen = this.wheelRestLen;
    this.currentEqLen = this.wheelEqLen;

    const comOffsetY = this.isOffroad ? 0.08 : isSuv ? 0.06 : 0.04;
    this.wheelAttachY = comOffsetY - 0.14;
    this.restBodyAboveGround = this.wheelRadiusAvg + this.wheelEqLen - this.wheelAttachY;
    this.currentRestBodyAboveGround = this.restBodyAboveGround;
    this.baseRollInfluence = (this.isOffroad ? 0.14 : isSuv ? 0.11 : 0.085) * 1.15;
    this.frontArbStiffness = spec.mass * (this.isOffroad ? 6.5 : isSuv ? 11.5 : 14.5) * 0.85;
    this.rearArbStiffness = spec.mass * (this.isOffroad ? 5.5 : isSuv ? 9.5 : 11.5) * 0.85;

    // Steering rack headroom calibrated cleanly (-28% cumulative on player steering so corners demand real deceleration)
    this.baseFrontSteerRad =
      (clamp(spec.maxSteerDeg * (isNpc ? 1.68 : 1.22), isNpc ? 48 : 35, isNpc ? 64 : 47) * Math.PI) / 180;
    this.frontSplit = this.drivetrain === 'fwd' ? 0.65 : this.drivetrain === 'awd' ? 0.44 : 0.32;
    this.wheelRadii = [spec.frontRadius, spec.frontRadius, spec.rearRadius, spec.rearRadius];
    this.wheelLocalX = [
      spec.frontHalfTrack,
      -spec.frontHalfTrack,
      spec.rearHalfTrack,
      -spec.rearHalfTrack,
    ];
    this.wheelLocalZ = [
      spec.frontTireZ,
      spec.frontTireZ,
      spec.rearTireZ,
      spec.rearTireZ,
    ];
    this.wheelMaxTravelCm = (this.isOffroad ? 0.44 : 0.32) * 100;

    // Calibrated across the garage (+15% acceleration boost in Ammo engine)
    const rawAccel = Math.max(13.5, spec.gearTorque[0] ?? 14.5);
    const accelMult =
      this.isOffroad ? 0.42 :
      isSuv ? 0.54 :
      spec.id === 'i30' ? 0.54 :
      0.56;
    this.peakEngineForce = spec.mass * rawAccel * accelMult * 1.15;
    // Calibrated as per-substep Bullet impulses for the 1/120s fixed timestep (~85% front / 15% rear static split; +15% brake boost)
    this.baseBrakeFront = spec.mass * 0.098 * 1.15;
    this.baseBrakeRear = spec.mass * 0.017 * 1.15;
    this.totalBaseBrake = this.baseBrakeFront + this.baseBrakeRear;
    this.baseHandbrake = spec.mass * 0.145;
    this.baseMaxSuspForce = spec.mass * 38;

    const boxW = clamp(spec.physBoxSize[0] * 0.48, 0.72, 1.22);
    const boxH = clamp(spec.physBoxSize[1] * 0.35, 0.3, 0.52);
    const boxL = clamp(spec.physBoxSize[2] * 0.48, 1.8, 2.55);
    this.chassisCompound = new A.btCompoundShape();
    this.tmpVec.setValue(boxW, boxH, boxL);
    this.chassisBoxShape = new A.btBoxShape(this.tmpVec);
    const localTrans = new A.btTransform();
    localTrans.setIdentity();
    this.tmpVec.setValue(0, comOffsetY, 0);
    localTrans.setOrigin(this.tmpVec);
    this.chassisCompound.addChildShape(localTrans, this.chassisBoxShape);
    A.destroy(localTrans);

    const startY = this.currentRestBodyAboveGround;
    this.tmpTransform.setIdentity();
    this.tmpVec.setValue(0, startY, 0);
    this.tmpTransform.setOrigin(this.tmpVec);
    this.chassisMotionState = new A.btDefaultMotionState(this.tmpTransform);

    const localInertia = new A.btVector3(0, 0, 0);
    this.chassisCompound.calculateLocalInertia(spec.mass, localInertia);
    const carInfo = new A.btRigidBodyConstructionInfo(
      spec.mass,
      this.chassisMotionState,
      this.chassisCompound,
      localInertia,
    );
    carInfo.set_m_friction(0.3);
    carInfo.set_m_restitution(0.08);
    this.carBody = new A.btRigidBody(carInfo);
    this.carBody.setActivationState(DISABLE_DEACTIVATION);
    this.carBody.setDamping(this.baseLinearDamping, this.baseAngularDamping);
    this.world.addRigidBody(this.carBody);
    A.destroy(localInertia);
    A.destroy(carInfo);

    // 4. Bullet btRaycastVehicle + tuning
    this.tuning = new A.btVehicleTuning();
    this.tuning.set_m_suspensionStiffness(this.baseSuspStiffness);
    const compDamp = 2 * Math.sqrt(this.baseSuspStiffness) * 0.34;
    const relaxDamp = 2 * Math.sqrt(this.baseSuspStiffness) * 0.46;
    this.tuning.set_m_suspensionCompression(compDamp);
    this.tuning.set_m_suspensionDamping(relaxDamp);
    this.tuning.set_m_maxSuspensionTravelCm(this.wheelMaxTravelCm);
    this.tuning.set_m_maxSuspensionForce(this.baseMaxSuspForce);
    this.tuning.set_m_frictionSlip(this.isOffroad ? 2.7 : 3.05);

    this.raycaster = new A.btDefaultVehicleRaycaster(this.world);
    this.vehicle = new A.btRaycastVehicle(this.tuning, this.carBody, this.raycaster);
    // Bullet coordinate system: right=0 (X), up=1 (Y), forward=2 (Z)
    this.vehicle.setCoordinateSystem(0, 1, 2);
    this.world.addAction(this.vehicle);

    const wheelDefs = [
      { x: spec.frontHalfTrack, z: spec.frontTireZ, r: spec.frontRadius, isFront: true },
      { x: -spec.frontHalfTrack, z: spec.frontTireZ, r: spec.frontRadius, isFront: true },
      { x: spec.rearHalfTrack, z: spec.rearTireZ, r: spec.rearRadius, isFront: false },
      { x: -spec.rearHalfTrack, z: spec.rearTireZ, r: spec.rearRadius, isFront: false },
    ];
    const wheelDir = new A.btVector3(0, -1, 0);
    const wheelAxle = new A.btVector3(-1, 0, 0);
    for (let i = 0; i < 4; i++) {
      const wd = wheelDefs[i];
      this.tmpVec.setValue(wd.x, this.wheelAttachY, wd.z);
      const wi = this.vehicle.addWheel(
        this.tmpVec,
        wheelDir,
        wheelAxle,
        this.currentRestLen,
        wd.r,
        this.tuning,
        wd.isFront,
      );
      wi.set_m_suspensionStiffness(this.baseSuspStiffness);
      wi.set_m_wheelsDampingCompression(compDamp);
      wi.set_m_wheelsDampingRelaxation(relaxDamp);
      wi.set_m_frictionSlip(this.isOffroad ? 2.2 : 2.5);
      wi.set_m_rollInfluence(this.baseRollInfluence);
      wi.set_m_maxSuspensionTravelCm(this.wheelMaxTravelCm);
      wi.set_m_maxSuspensionForce(this.baseMaxSuspForce);
    }
    A.destroy(wheelDir);
    A.destroy(wheelAxle);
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
    const targetBodyY = avgGroundY + this.currentRestBodyAboveGround;

    // Update road slab beneath car
    this.tmpTransform.setIdentity();
    this.tmpVec.setValue(posX, avgGroundY - ROAD_SLAB_HALF_H, posZ);
    this.tmpTransform.setOrigin(this.tmpVec);
    this.floorBody.setWorldTransform(this.tmpTransform);
    this.floorMotionState.setWorldTransform(this.tmpTransform);

    // Update chassis pose & velocity
    this.tmpTransform.setIdentity();
    this.tmpVec.setValue(posX, targetBodyY, posZ);
    this.tmpTransform.setOrigin(this.tmpVec);
    this.tmpQuat.setValue(0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5));
    this.tmpTransform.setRotation(this.tmpQuat);
    this.carBody.setWorldTransform(this.tmpTransform);
    this.chassisMotionState.setWorldTransform(this.tmpTransform);

    this.tmpVec.setValue(sinY * speed + cosY * latVel, 0, cosY * speed - sinY * latVel);
    this.carBody.setLinearVelocity(this.tmpVec);
    this.tmpVec.setValue(0, yawRate, 0);
    this.carBody.setAngularVelocity(this.tmpVec);
    this.carBody.activate(true);

    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.initializedPose = true;
  }

  public syncExternalVelocities(speed: number, latVel: number, yawRate: number, yaw: number): void {
    if (this.disposed || !this.initializedPose) return;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const lv = this.carBody.getLinearVelocity();
    const av = this.carBody.getAngularVelocity();
    this.tmpVec.setValue(sinY * speed + cosY * latVel, clamp(lv.y(), -6, 6), cosY * speed - sinY * latVel);
    this.carBody.setLinearVelocity(this.tmpVec);
    this.tmpVec.setValue(clamp(av.x(), -1.5, 1.5), yawRate, clamp(av.z(), -1.5, 1.5));
    this.carBody.setAngularVelocity(this.tmpVec);
    this.carBody.activate(true);

    this.lastSpeed = speed;
    this.lastLatVel = latVel;
  }

  public reset(posX = 0, avgGroundY = 0, posZ = 0, yaw = 0): void {
    if (this.disposed) return;
    this.syncPoseAndVelocity(posX, avgGroundY, posZ, yaw, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      this.vehicle.applyEngineForce(0, i);
      this.vehicle.setBrake(0, i);
      this.vehicle.setSteeringValue(0, i);
    }
    this.steerState = 0;
    this.brakeState = 0;
    this.gear = 1;
    this.rpm = 840;
    this.shiftCooldown = 0;
    this.shiftCutTimer = 0;
    this.absPhase = 0;
    this.curbDistPhase = 0;
    this.prevWheelCurb.fill(0);
    this.wheelRumbleTravel.fill(0);
    this.prevWheelSkid.fill(0);
    this.wheelOmegaOut.fill(0);
    this.wheelTravelOut.fill(0);
    this.wheelContactOut.fill(true);
  }

  public step(params: AmmoStepParams): AmmoStepResult {
    const dt = Math.max(1 / 240, Math.min(0.05, params.dt));
    const sinY = Math.sin(params.yaw);
    const cosY = Math.cos(params.yaw);
    const tune = params.tuning;

    if (!this.initializedPose) {
      this.syncPoseAndVelocity(params.posX, params.avgGroundY, params.posZ, params.yaw, 0, 0, 0);
    }
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    if (this.shiftCutTimer > 0) this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    this.absPhase = (this.absPhase + dt * 22.0 * Math.PI * 2) % (Math.PI * 2);

    const rawBrake = clamp(params.brake, 0, 1);
    if (params.throttle > 0.03 && rawBrake <= 0.03) {
      this.brakeState = 0;
    } else {
      const brakeLambda = (rawBrake > this.brakeState ? 11.5 : 28.0) * clamp(tune.brakeForceScale, 0.7, 1.5);
      this.brakeState = damp(this.brakeState, rawBrake, brakeLambda, dt);
    }
    const effectiveBrake = this.brakeState;
    const shapedBrake = effectiveBrake * (0.68 + 0.32 * effectiveBrake);

    // 1. Orient single wide road slab from 4-corner road heights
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
    const slabQ = quatFromBasis(lx, ly, lz, nx, ny, nz, fx, fy, fz);

    this.tmpTransform.setIdentity();
    this.tmpVec.setValue(
      params.posX - nx * ROAD_SLAB_HALF_H,
      params.avgGroundY - ny * ROAD_SLAB_HALF_H,
      params.posZ - nz * ROAD_SLAB_HALF_H,
    );
    this.tmpTransform.setOrigin(this.tmpVec);
    this.tmpQuat.setValue(slabQ.x, slabQ.y, slabQ.z, slabQ.w);
    this.tmpTransform.setRotation(this.tmpQuat);
    this.floorBody.setWorldTransform(this.tmpTransform);
    this.floorMotionState.setWorldTransform(this.tmpTransform);

    // 2. Smoothly keep chassis XZ & height synced without breaking Bullet's contact cache
    const nat = params.nativeParams;
    const restLenScale = clamp(nat?.ammoRestLengthScale ?? 1.0, 0.65, 1.5);
    const restLenChanged = Math.abs(restLenScale - this.lastRestLengthScale) > 0.005;
    if (restLenChanged) {
      this.lastRestLengthScale = restLenScale;
      this.currentRestLen = this.wheelRestLen * restLenScale;
      const expectedSag = (9.81 * 0.25) / this.baseSuspStiffness;
      this.currentEqLen = Math.max(0.08, this.currentRestLen - expectedSag);
      this.currentRestBodyAboveGround = this.wheelRadiusAvg + this.currentEqLen - this.wheelAttachY;
    }

    const preTrans = this.carBody.getWorldTransform();
    const preOrigin = preTrans.getOrigin();
    const curX = preOrigin.x();
    const curY = preOrigin.y();
    const curZ = preOrigin.z();
    const expectedBodyY = params.avgGroundY + this.currentRestBodyAboveGround;
    const dxSync = params.posX - curX;
    const dzSync = params.posZ - curZ;
    const xzDrift = Math.hypot(dxSync, dzSync);
    const yDrift = Math.abs(expectedBodyY - curY);
    const hardResync = xzDrift > 1.75 || yDrift > 0.95;
    if (hardResync) {
      this.tmpVec.setValue(
        params.posX,
        clamp(curY, expectedBodyY - 0.55, expectedBodyY + 0.55),
        params.posZ,
      );
      preTrans.setOrigin(this.tmpVec);
      this.carBody.setWorldTransform(preTrans);
      this.chassisMotionState.setWorldTransform(preTrans);
    } else if (xzDrift > 0.18 || yDrift > 0.40) {
      const xzBlend = xzDrift > 0.18 ? clamp(dt * 8.0, 0, 0.25) : 0;
      const targetY =
        yDrift > 0.40 ? clamp(curY, expectedBodyY - 0.40, expectedBodyY + 0.40) : curY;
      const nextY = yDrift > 0.40 ? curY + (targetY - curY) * clamp(dt * 12.0, 0, 0.35) : curY;
      this.tmpVec.setValue(curX + dxSync * xzBlend, nextY, curZ + dzSync * xzBlend);
      preTrans.setOrigin(this.tmpVec);
      this.carBody.setWorldTransform(preTrans);
      this.chassisMotionState.setWorldTransform(preTrans);
    }

    // Read Bullet's live basis & velocities (world-space X=left, Y=up, Z=forward)
    const preRot = preTrans.getRotation();
    const pqx = preRot.x();
    const pqy = preRot.y();
    const pqz = preRot.z();
    const pqw = preRot.w();
    const blX = 1 - 2 * (pqy * pqy + pqz * pqz);
    const blY = 2 * (pqx * pqy + pqw * pqz);
    const blZ = 2 * (pqx * pqz - pqw * pqy);
    const buX = 2 * (pqx * pqy - pqw * pqz);
    const buY = 1 - 2 * (pqx * pqx + pqz * pqz);
    const buZ = 2 * (pqy * pqz + pqw * pqx);
    const curFx = 2 * (pqx * pqz + pqw * pqy);
    const curFy = 2 * (pqy * pqz - pqw * pqx);
    const curFz = 1 - 2 * (pqx * pqx + pqy * pqy);
    const curYawLen = Math.hypot(curFx, curFz) || 1;
    const bodySinY = curFx / curYawLen;
    const bodyCosY = curFz / curYawLen;

    const curLvObj = this.carBody.getLinearVelocity();
    const curAvObj = this.carBody.getAngularVelocity();
    const curLvX = curLvObj.x();
    const curLvZ = curLvObj.z();
    const curAvY = curAvObj.y();
    const curFwdSpd = curLvX * bodySinY + curLvZ * bodyCosY;
    const curLatVel = curLvX * bodyCosY - curLvZ * bodySinY;
    const absSpd = Math.abs(curFwdSpd);
    const vSq = absSpd * absSpd;

    // 3. Speed-progressive steering weight, self-aligning drift feel & Ackermann geometry
    const isDrift = params.driveMode === 'drift' && !this.isNpc;
    const isSport = params.driveMode === 'sport';
    const rawSteer = clamp(params.steerInput, -1, 1);
    const linW = clamp(tune.steerLinearity, 0.15, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linW * Math.abs(rawSteer) + (1 - linW) * rawSteer * rawSteer);

    const curSlipRad = Math.atan2(curLatVel, Math.max(2.0, absSpd));
    const curSlipDeg = Math.abs((curSlipRad * 180) / Math.PI);

    let baseSteerRate: number;
    if (this.isNpc) {
      baseSteerRate = Math.abs(rawSteer) < 0.05 ? 23.0 : 20.5;
    } else {
      const speedSteerNorm = clamp((absSpd - 6.0) / 52.0, 0, 1);
      const speedHeavy = speedSteerNorm * (0.45 + 0.55 * speedSteerNorm);
      const isReturningToCenter =
        Math.abs(rawSteer) < 0.05 ||
        (Math.sign(shapedSteer) === Math.sign(this.steerState) &&
          Math.abs(shapedSteer) < Math.abs(this.steerState));
      const isCounterInput =
        Math.abs(shapedSteer) > 0.08 &&
        Math.sign(shapedSteer) === Math.sign(curSlipRad) &&
        curSlipDeg > 3.5;

      if (isReturningToCenter) {
        // Caster self-centering strengthens at speed so releasing steer straightens cleanly
        baseSteerRate = 22.5 + speedHeavy * 6.5;
      } else if (isCounterInput) {
        // Keep counter-steering responsive enough to catch slides
        baseSteerRate = 17.5;
      } else {
        // Turning in becomes progressively heavier and slower as speed climbs toward 200+ km/h
        const respBoost = clamp(this.spec.steerRespBoost, 0.85, 1.35);
        baseSteerRate = 18.5 * respBoost * (1.0 - speedHeavy * 0.72);
      }
    }
    const steerRate = baseSteerRate * clamp(tune.steerSpeedScale, 0.6, 1.6);
    this.steerState = damp(this.steerState, shapedSteer, steerRate, dt);

    // Progressive self-aligning counter-steer assist (continuous across hands-off, counter-steer & deep slides)
    const assistScale = clamp(tune.counterSteerAssist, 0, 1.5);
    const slipAlignBlend =
      !this.isNpc && absSpd > 5.0 && curSlipDeg > 3.5 && assistScale > 0.01
        ? clamp((curSlipDeg - 3.5) / 8.5, 0, 1)
        : 0;
    const isCounterSteering =
      Math.abs(this.steerState) > 0.08 && Math.sign(this.steerState) === Math.sign(curSlipRad);
    const isDeepeningDrift =
      Math.abs(this.steerState) > 0.08 && Math.sign(this.steerState) !== Math.sign(curSlipRad);

    const turnScale = this.isNpc ? 1.0 : 0.72;
    const playerSteerGain = this.isNpc ? 1.0 : turnScale * 1.3225;
    const specModeLat = isDrift
      ? this.spec.peakLatAccel.drift
      : isSport
        ? this.spec.peakLatAccel.sport
        : this.spec.peakLatAccel.normal;
    const targetLat = this.isNpc
      ? (isDrift ? 25.4 : isSport ? 25.8 : 23.2) *
        clamp(tune.highSpeedSteerAuthority, 0.65, 1.35)
      : specModeLat * 1.10 * clamp(tune.highSpeedSteerAuthority, 0.55, 1.35);
    const speedExtraFade = this.isNpc
      ? clamp(1.0 - absSpd / 55.0, 0.25, 1.0)
      : clamp(1.0 - absSpd / 40.0, 0.0, 1.0);
    const minLockFloor = this.isNpc ? 0.095 : isDrift ? 0.020 : 0.015;
    const counterLockHeadroom =
      isCounterSteering && isDrift ? clamp((curSlipDeg - 6.0) / 18.0, 0, 1) * 0.14 : 0;
    const deepDriftLockTrim =
      isDeepeningDrift && isDrift ? clamp((curSlipDeg - 18.0) / 22.0, 0, 1) * 0.08 : 0;
    const lockCap =
      absSpd > 4.5 && curFwdSpd >= -0.5
        ? Math.min(
            this.baseFrontSteerRad,
            Math.max(
              minLockFloor,
              Math.atan2(this.spec.wheelbase * targetLat, Math.max(1.0, vSq)) +
                (isDrift ? 0.048 : isSport ? 0.030 : 0.024) * turnScale * speedExtraFade +
                (params.handbrake ? 0.075 * clamp(1.0 - absSpd / 55.0, 0.15, 1.0) : 0.0) +
                counterLockHeadroom -
                deepDriftLockTrim,
            ),
          )
        : this.baseFrontSteerRad;

    const driverSteerRad = this.steerState * lockCap * tune.steerAngleScale * playerSteerGain;
    let effectiveSteerRad = driverSteerRad;
    if (slipAlignBlend > 0) {
      const targetAlignRad = clamp(
        curSlipRad * (isDrift ? 0.62 : 0.30) * assistScale,
        -0.44,
        0.44,
      );
      let assistWeight = 0;
      if (!isCounterSteering && !isDeepeningDrift) {
        // Hands-off / feathering: front tires self-align smoothly toward travel direction
        assistWeight = 0.85 * slipAlignBlend;
      } else if (isCounterSteering) {
        // Active counter-steer: guide toward ideal slip target & damp snap-back over-lock
        assistWeight = 0.45 * slipAlignBlend;
      } else {
        // Turning deeper into slide: preserve initiation freedom up to ~20 deg, guard against blind spinouts
        assistWeight = clamp((curSlipDeg - 20.0) / 18.0, 0, 1) * (isDrift ? 0.42 : 0.65);
      }
      const normAssist = clamp(assistScale, 0, 1.2) / Math.max(0.01, Math.max(1.0, assistScale));
      effectiveSteerRad =
        driverSteerRad + (targetAlignRad - driverSteerRad) * assistWeight * normAssist;
    }

    const steerAngle = clamp(effectiveSteerRad, -this.baseFrontSteerRad, this.baseFrontSteerRad);

    // Ackermann steering geometry (inner wheel turns sharper than outer wheel)
    const absSteer = Math.abs(steerAngle);
    let steerLeft = steerAngle;
    let steerRight = steerAngle;
    if (absSteer > 0.004) {
      const turnRadius = this.spec.wheelbase / Math.tan(absSteer);
      const halfTrack = this.spec.frontHalfTrack;
      const innerRaw = Math.atan2(this.spec.wheelbase, Math.max(0.35, turnRadius - halfTrack));
      const outerRaw = Math.atan2(this.spec.wheelbase, turnRadius + halfTrack);
      const ackBlend = isDrift ? 0.64 : 0.88;
      const innerAngle = absSteer + (innerRaw - absSteer) * ackBlend;
      const outerAngle = absSteer + (outerRaw - absSteer) * ackBlend;
      const sgn = Math.sign(steerAngle);
      if (sgn > 0) {
        // Left turn: wheel 0 (+X left) is inner, wheel 1 (-X right) is outer
        steerLeft = clamp(innerAngle, 0, this.baseFrontSteerRad * 1.12);
        steerRight = clamp(outerAngle, 0, this.baseFrontSteerRad);
      } else {
        // Right turn: wheel 1 (-X right) is inner, wheel 0 (+X left) is outer
        steerLeft = -clamp(outerAngle, 0, this.baseFrontSteerRad);
        steerRight = -clamp(innerAngle, 0, this.baseFrontSteerRad * 1.12);
      }
    }
    this.vehicle.setSteeringValue(steerLeft, 0);
    this.vehicle.setSteeringValue(steerRight, 1);

    // 4. Per-wheel suspension, load-sensitive tire grip, drivetrain balance & trail-braking
    const steerDemand = clamp((Math.abs(this.steerState) - 0.12) / 0.55, 0, 1);
    const slideBlend = clamp((curSlipDeg - 3.5) / 14.0, 0, 1);
    const throttleOverdrive = params.throttle > 0.25 ? clamp((params.throttle - 0.25) / 0.75, 0, 1) : 0;
    const isBrakingNow = !params.handbrake && shapedBrake > 0.04;
    const liftOffRecover =
      !params.handbrake && !isBrakingNow && params.throttle < 0.14
        ? clamp((0.14 - params.throttle) / 0.14, 0, 1)
        : 0;
    const driftInitiate = clamp(
      Math.max(
        steerDemand * (0.28 + 0.72 * throttleOverdrive),
        slideBlend * (0.90 - 0.32 * liftOffRecover),
        params.handbrake ? 1.0 : 0.0,
      ),
      0,
      1,
    );
    const minRearDriftMult = clamp(0.78 / Math.max(0.75, tune.driftSlideScale), 0.66, 0.86);
    const progressiveRearDriftMult = clamp(
      0.94 - (0.94 - minRearDriftMult) * driftInitiate + 0.05 * liftOffRecover * slideBlend,
      minRearDriftMult,
      0.96,
    );

    // Read ONLY Ammo.js (Bullet) native solver parameters (strict engine isolation)
    const compDampScale = clamp(nat?.compressionDampingScale ?? 1.0, 0.5, 1.8);
    const relaxDampScale = clamp(nat?.relaxationDampingScale ?? 1.0, 0.5, 1.8);
    const frictionSlipScale = clamp(nat?.frictionSlipScale ?? 1.0, 0.6, 1.5);
    const rollInfluenceScale = clamp(nat?.rollInfluenceScale ?? 1.0, 0.2, 2.0);
    const maxTravelScale = clamp(nat?.maxTravelScale ?? 1.0, 0.6, 1.6);
    const maxSuspForceScale = clamp(nat?.ammoMaxSuspForceScale ?? 1.0, 0.5, 2.0);
    const bumpStopScale = clamp(nat?.ammoBumpStopScale ?? 1.0, 0.0, 2.5);
    const frontGripScale = clamp(nat?.ammoFrontGripScale ?? 1.0, 0.7, 1.3);
    const rearGripScale = clamp(nat?.ammoRearGripScale ?? 1.0, 0.7, 1.3);
    const arbFrontScale = clamp(nat?.ammoAntiRollFrontScale ?? 1.0, 0.0, 2.0);
    const arbRearScale = clamp(nat?.ammoAntiRollRearScale ?? 1.0, 0.0, 2.0);
    const chassisDampScale = clamp(nat?.ammoChassisDampScale ?? 1.0, 0.3, 2.2);
    const driveBiasOffset = clamp(nat?.ammoDriveBiasOffset ?? 0.0, -0.35, 0.35);
    const brakeBiasFront = clamp(nat?.ammoBrakeBiasFront ?? 0.85, 0.45, 0.95);
    const ebdScale = clamp(nat?.ammoEbdScale ?? 1.0, 0.0, 2.0);
    const absStrengthScale = clamp(nat?.ammoAbsStrengthScale ?? 1.0, 0.0, 2.0);
    const engineBrakingScale = clamp(nat?.ammoEngineBrakingScale ?? 1.0, 0.0, 2.5);
    const aeroDragScale = clamp(nat?.ammoAeroDragScale ?? 1.0, 0.5, 1.8);
    const downforceScale = clamp(nat?.ammoDownforceScale ?? 1.0, 0.4, 2.0);
    const curbRumbleScale = clamp(nat?.ammoCurbRumbleScale ?? 1.0, 0.0, 2.5);
    const offroadDragScale = clamp(nat?.ammoOffroadDragScale ?? 1.0, 0.2, 2.5);
    const linDampScale = clamp(nat?.ammoLinearDampingScale ?? 1.0, 0.0, 4.0);
    const angDampScale = clamp(nat?.ammoAngularDampingScale ?? 1.0, 0.2, 2.5);
    const solverIters = Math.round(clamp(nat?.ammoSolverIterations ?? 10, 4, 24));
    const topSpeedScale = clamp(tune.topSpeedScale, 0.7, 1.4);

    if (
      Math.abs(linDampScale - this.lastLinearDampingScale) > 0.005 ||
      Math.abs(angDampScale - this.lastAngularDampingScale) > 0.005
    ) {
      this.lastLinearDampingScale = linDampScale;
      this.lastAngularDampingScale = angDampScale;
      this.carBody.setDamping(
        this.baseLinearDamping * linDampScale,
        this.baseAngularDamping * angDampScale,
      );
    }
    if (solverIters !== this.lastSolverIterations) {
      this.lastSolverIterations = solverIters;
      this.world.getSolverInfo().set_m_numIterations(solverIters);
    }

    const travelChanged = Math.abs(maxTravelScale - this.lastMaxTravelScale) > 0.01;
    if (travelChanged) {
      this.lastMaxTravelScale = maxTravelScale;
    }
    const maxForceChanged = Math.abs(maxSuspForceScale - this.lastMaxSuspForceScale) > 0.005;
    if (maxForceChanged) {
      this.lastMaxSuspForceScale = maxSuspForceScale;
    }

    const suspStiff = this.baseSuspStiffness * clamp(tune.suspensionStiffnessScale, 0.65, 1.45);
    const dampSpeedBoost = 1.0 + clamp(absSpd / 55.0, 0, 0.26);
    const compDamp = 2 * Math.sqrt(suspStiff) * 0.36 * dampSpeedBoost * compDampScale;
    const relaxDamp = 2 * Math.sqrt(suspStiff) * 0.50 * dampSpeedBoost * relaxDampScale;
    const modeGrip = this.isNpc
      ? isDrift ? 0.99 : isSport ? 1.14 : 1.06
      : isDrift ? 0.94 : isSport ? 1.07 : 1.0;
    const baseSlip = (this.isNpc
      ? (this.isOffroad ? 3.22 : 3.64) *
        clamp(0.95 + (tune.lateralGripScale - 1.0) * 0.35, 0.8, 1.35) *
        modeGrip
      : (this.isOffroad ? 1.68 : 1.78) *
        clamp(0.92 + (tune.lateralGripScale - 1.0) * 0.34, 0.72, 1.30) *
        modeGrip) * frictionSlipScale;
    const highSpeedGripNorm = !this.isNpc ? clamp((absSpd - 18.0) / 40.0, 0, 1) : 0;

    const nomWheelLoadN = this.spec.mass * 9.81 * 0.25;
    const weightTransfer = clamp(tune.weightTransferScale, 0.4, 1.6);
    const trailSteerFactor = clamp((Math.abs(this.steerState) - 0.10) / 0.50, 0, 1);
    const trailBrakeStrength = isBrakingNow
      ? clamp(shapedBrake * trailSteerFactor * tune.trailBrakeTurnIn * 0.032, 0, 0.042)
      : 0;

    const isFwd = this.drivetrain === 'fwd';
    const isRwd = this.drivetrain === 'rwd';
    const isAwd = this.drivetrain === 'awd';
    const standingBurnoutHold =
      !this.isNpc &&
      params.throttle > 0.25 &&
      absSpd < 3.4 &&
      ((params.brake > 0.14 && curFwdSpd >= -0.5) || (params.handbrake && !isFwd));
    const burnoutDriveActive =
      standingBurnoutHold && (params.transmissionMode === 'auto' || params.requestedGear >= 1);
    const lowSpdWindow = clamp(1.0 - Math.max(0, absSpd - 2.0) / 14.5, 0, 1);
    const launchThrottleExcess =
      params.throttle > 0.40 ? clamp((params.throttle - 0.40) / 0.60, 0, 1) : 0;
    const inLowGear = this.gear === 1 || (this.gear === 2 && absSpd < 16.5);
    const spinTuneScale = clamp(tune.launchWheelspinScale + 0.55, 0.35, 1.85);
    const drivetrainSpinBias = isRwd ? 1.0 : isAwd ? 0.72 : 0.65;
    const lowSpdPowerSpin =
      !this.isNpc && inLowGear && curFwdSpd >= -0.5 && launchThrottleExcess > 0
        ? clamp(
            lowSpdWindow *
              launchThrottleExcess *
              drivetrainSpinBias *
              spinTuneScale *
              (isDrift ? 1.25 : isSport ? 1.05 : 0.92),
            0,
            1,
          )
        : 0;
    const donutIntent =
      !this.isNpc &&
      curFwdSpd >= -0.5 &&
      (burnoutDriveActive || lowSpdPowerSpin > 0.16) &&
      absSpd < 16.5 &&
      Math.abs(this.steerState) > 0.22 &&
      params.throttle > 0.42
        ? clamp(
            ((Math.abs(this.steerState) - 0.22) / 0.56) *
              clamp((params.throttle - 0.42) / 0.45, 0, 1) *
              clamp(1.0 - Math.max(0, absSpd - 4.0) / 12.5, 0, 1),
            0,
            1,
          )
        : 0;

    const wheelCompression: [number, number, number, number] = [0, 0, 0, 0];
    const wheelTraction: [number, number, number, number] = [1, 1, 1, 1];
    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const off = clamp(params.wheels[i].offRoadBlend, 0, 1);
      const curb = clamp(params.wheels[i].curbFactor, 0, 1);
      const offMult = 1.0 - off * (1.0 - clamp(this.spec.offRoadRetention * tune.offRoadGripScale, 0.52, 0.98));
      const curbGripMult = 1.0 - curb * (this.isOffroad ? 0.03 : 0.06);

      const wi = this.vehicle.getWheelInfo(i);
      const ri = wi.get_m_raycastInfo();
      const suspForce = wi.get_m_wheelsSuspensionForce();
      const inContact = ri.get_m_isInContact() || suspForce > 0.01;
      wheelCompression[i] = inContact
        ? clamp(this.currentRestLen - ri.get_m_suspensionLength(), 0, this.currentRestLen)
        : 0;
      wheelTraction[i] = inContact
        ? clamp(suspForce / Math.max(1, nomWheelLoadN), 0.25, 1.55) *
          (1.0 - off * 0.34) *
          (1.0 - this.prevWheelSkid[i] * 0.48)
        : 0.08;

      // Load sensitivity: prevent braking pitch dive from double-penalizing rear lateral grip
      const rawLoadRatio = inContact
        ? clamp(suspForce / Math.max(1, nomWheelLoadN), 0.35, 1.85)
        : 0.35;
      const loadRatio = !isFront && isBrakingNow ? Math.max(0.68, rawLoadRatio) : rawLoadRatio;
      const loadSensRaw = 0.88 + 0.12 * Math.pow(loadRatio, 0.72);
      let loadSensMult = clamp(1.0 + (loadSensRaw - 1.0) * weightTransfer, 0.82, 1.11);
      if (!isFront && isBrakingNow) {
        // Compensate gently for Bullet's physical rear normal-force drop under nose dive
        const diveComp = 1.0 + clamp((1.0 - rawLoadRatio) * 0.42 * shapedBrake, 0, 0.26);
        loadSensMult = Math.max(1.0, loadSensMult) * diveComp;
      }

      // Keep rear lateral grip planted during braking; mild turn-in bite only with intentional steering
      const brakePitchBias = isFront
        ? 1.0 + trailBrakeStrength
        : 1.0 - trailBrakeStrength * (isDrift ? 0.55 : 0.22);
      let driveTractionBias = 1.0;
      if (throttleOverdrive > 0) {
        if (isRwd && !isFront) {
          driveTractionBias = 1.0 - throttleOverdrive * (isDrift ? 0.11 : 0.07);
        } else if (isFwd && isFront) {
          driveTractionBias = 1.0 - throttleOverdrive * steerDemand * 0.09;
        }
      }

      // Standing burnout & low-speed launch / donut grip breakaway
      let burnoutGripMult = 1.0;
      if (burnoutDriveActive) {
        if (!isFwd) {
          burnoutGripMult = isFront ? 1.10 : 0.42;
        } else {
          burnoutGripMult = isFront ? 0.46 : 1.10;
        }
      } else if (lowSpdPowerSpin > 0.02 || donutIntent > 0.02) {
        if (!isFwd && !isFront) {
          const drop = clamp(
            lowSpdPowerSpin * (isRwd ? 0.38 : 0.28) + donutIntent * (isRwd ? 0.30 : 0.22),
            0,
            0.56,
          );
          burnoutGripMult = 1.0 - drop;
        } else if (!isFwd && isFront && donutIntent > 0.05) {
          // Keep front planted so the car pivots around the nose in a donut
          burnoutGripMult = 1.0 + donutIntent * 0.12;
        } else if (isFwd && isFront) {
          burnoutGripMult = 1.0 - clamp(lowSpdPowerSpin * 0.28, 0, 0.32);
        }
      }

      const axleBias = isFront
        ? (isDrift ? 1.06 : 1.03) * frontGripScale
        : (isDrift ? 1.0 : 1.06) * rearGripScale;
      const highSpeedAxleFade = 1.0 - highSpeedGripNorm * (isFront ? 0.28 : 0.15);
      const rearDriftMult = isDrift && !isFront ? (isBrakingNow ? Math.max(0.86, progressiveRearDriftMult) : progressiveRearDriftMult) : 1.0;
      const handbrakeRearDrop = !isFront && params.handbrake && !burnoutDriveActive ? 0.62 : 1.0;

      const bumpRatio = clamp(
        (wheelCompression[i] - this.currentRestLen * 0.62) / Math.max(0.01, this.currentRestLen * 0.38),
        0,
        1,
      );
      const localSuspStiff = suspStiff * (1.0 + bumpRatio * bumpRatio * 0.38 * bumpStopScale);
      wi.set_m_suspensionStiffness(localSuspStiff);
      wi.set_m_wheelsDampingCompression(compDamp);
      wi.set_m_wheelsDampingRelaxation(relaxDamp);
      wi.set_m_frictionSlip(
        baseSlip *
          offMult *
          curbGripMult *
          loadSensMult *
          brakePitchBias *
          driveTractionBias *
          burnoutGripMult *
          axleBias *
          highSpeedAxleFade *
          rearDriftMult *
          handbrakeRearDrop,
      );
      wi.set_m_rollInfluence(this.baseRollInfluence * (isDrift ? 1.03 : 1.0) * rollInfluenceScale);
      if (travelChanged) {
        wi.set_m_maxSuspensionTravelCm(this.wheelMaxTravelCm * maxTravelScale);
      }
      if (restLenChanged) {
        wi.set_m_suspensionRestLength1(this.currentRestLen);
      }
      if (maxForceChanged) {
        wi.set_m_maxSuspensionForce(this.baseMaxSuspForce * maxSuspForceScale);
      }
    }

    // 5. RPM-Curve Gearbox, Gear-Ratio Torque, Shift Cut, Engine Braking & Progressive ABS
    const numGears = this.spec.gearRatios.length;
    const gearMaxSpeeds = this.spec.gearMaxSpeeds;
    const gearRatios = this.spec.gearRatios;
    const gearTorques = this.spec.gearTorque;
    const topSpeedLimit = params.speedLimitMps;
    const prevGear = this.gear;
    let engineForce = 0;
    let brakeFront = 0;
    let brakeRear = 0;
    let isEngineBraking = false;

    const targetBrakeFront = this.totalBaseBrake * brakeBiasFront;
    const targetBrakeRear = this.totalBaseBrake * (1.0 - brakeBiasFront);

    const rpmNormNow = clamp((this.rpm - 840) / 5900, 0, 1);
    const rpmTorqueCurve = evaluateEngineTorqueCurve(this.spec.torqueProfile, rpmNormNow);

    {
      const isAuto = params.transmissionMode === 'auto';
      if (isAuto) {
        if (params.brake > 0.04 && params.throttle < 0.04 && curFwdSpd <= 0.6) {
          this.gear = -1;
          const revRatio = clamp(-curFwdSpd / Math.max(1, params.maxReverseSpeedMps), 0, 1);
          engineForce = -this.peakEngineForce * 0.66 * (1.0 - 0.72 * revRatio) * params.brake;
        } else if (params.throttle > 0.04 && curFwdSpd < -0.6) {
          brakeFront = targetBrakeFront * tune.brakeForceScale * params.throttle;
          brakeRear = targetBrakeRear * tune.brakeForceScale * params.throttle;
        } else if (shapedBrake > 0.02 && curFwdSpd > 0.6 && !params.handbrake) {
          brakeFront = targetBrakeFront * tune.brakeForceScale * shapedBrake;
          brakeRear = targetBrakeRear * tune.brakeForceScale * shapedBrake;
          if (this.gear > 1 && this.shiftCooldown <= 0) {
            for (let g = 1; g <= numGears; g++) {
              if (curFwdSpd < gearMaxSpeeds[g - 1] * topSpeedScale * 0.74) {
                this.gear = g;
                this.shiftCooldown = 0.22;
                break;
              }
            }
          }
        } else {
          if (this.gear < 1) this.gear = 1;
          if (this.shiftCooldown <= 0) {
            if (
              this.gear < numGears &&
              curFwdSpd > gearMaxSpeeds[this.gear - 1] * topSpeedScale * (isSport ? 0.96 : 0.9)
            ) {
              this.gear += 1;
              this.shiftCooldown = 0.22;
            } else if (
              this.gear > 1 &&
              curFwdSpd < gearMaxSpeeds[this.gear - 2] * topSpeedScale * 0.72
            ) {
              this.gear -= 1;
              this.shiftCooldown = 0.22;
            }
          }
          const activeGIdx = clamp(this.gear - 1, 0, numGears - 1);
          const ratioFactor = (gearRatios[activeGIdx] ?? 1) / Math.max(0.5, gearRatios[0] ?? 2.8);
          const specGearTorque = (gearTorques[activeGIdx] ?? 10) / Math.max(10, gearTorques[0] ?? 14.5);
          const gearForceScale = clamp(0.62 * ratioFactor + 0.38 * specGearTorque, 0.38, 1.05);
          const spdRatio = clamp(Math.max(0, curFwdSpd) / Math.max(1, topSpeedLimit), 0, 1.05);
          const limiter = spdRatio > 0.94 ? clamp((1.0 - spdRatio) / 0.06, 0, 1) : 1.0;

          if (params.throttle > 0.03) {
            engineForce =
              this.peakEngineForce *
              clamp(tune.engineTorqueScale, 0.6, 1.5) *
              (isSport ? 1.1 : 1.0) *
              gearForceScale *
              rpmTorqueCurve *
              limiter *
              params.throttle;
          } else if (curFwdSpd > 2.2) {
            // Natural engine braking proportional to gear ratio & RPM
            isEngineBraking = true;
            engineForce =
              -this.spec.mass *
              (0.45 + 1.35 * ratioFactor) *
              (0.35 + 0.65 * rpmNormNow) *
              clamp(curFwdSpd / 12.0, 0, 1) *
              engineBrakingScale;
          }
        }
      } else {
        this.gear = clamp(params.requestedGear, -1, numGears);
        if (shapedBrake > 0.02 && !params.handbrake) {
          brakeFront = targetBrakeFront * tune.brakeForceScale * shapedBrake;
          brakeRear = targetBrakeRear * tune.brakeForceScale * shapedBrake;
        } else if (this.gear === -1) {
          const revRatio = clamp(-curFwdSpd / Math.max(1, params.maxReverseSpeedMps), 0, 1);
          engineForce = -this.peakEngineForce * 0.66 * (1.0 - 0.72 * revRatio) * params.throttle;
        } else if (this.gear >= 1) {
          const activeGIdx = clamp(this.gear - 1, 0, numGears - 1);
          const gMax = (gearMaxSpeeds[activeGIdx] ?? topSpeedLimit) * topSpeedScale;
          const gRatio = clamp(Math.max(0, curFwdSpd) / Math.max(1, gMax), 0, 1.05);
          const limiter = gRatio > 0.94 ? clamp((1.0 - gRatio) / 0.06, 0, 1) : 1.0;
          const ratioFactor = (gearRatios[activeGIdx] ?? 1) / Math.max(0.5, gearRatios[0] ?? 2.8);
          const specGearTorque = (gearTorques[activeGIdx] ?? 10) / Math.max(10, gearTorques[0] ?? 14.5);
          const gearForceScale = clamp(0.62 * ratioFactor + 0.38 * specGearTorque, 0.38, 1.05);

          if (params.throttle > 0.03) {
            engineForce =
              this.peakEngineForce *
              clamp(tune.engineTorqueScale, 0.6, 1.5) *
              gearForceScale *
              rpmTorqueCurve *
              limiter *
              params.throttle;
          } else if (curFwdSpd > 2.2) {
            isEngineBraking = true;
            engineForce =
              -this.spec.mass *
              (0.45 + 1.35 * ratioFactor) *
              (0.35 + 0.65 * rpmNormNow) *
              clamp(curFwdSpd / 12.0, 0, 1) *
              engineBrakingScale;
          }
        }
      }

      if (this.gear !== prevGear && this.gear >= 1 && prevGear >= 1) {
        this.shiftCutTimer = this.gear > prevGear ? 0.085 : 0.05;
      }
      if (this.shiftCutTimer > 0 && !isEngineBraking && engineForce > 0) {
        const cutAlpha = clamp(this.shiftCutTimer / 0.085, 0, 1);
        engineForce *= 1.0 - 0.78 * cutAlpha;
      }

      if (burnoutDriveActive) {
        if (params.transmissionMode === 'auto' || this.gear < 1) this.gear = 1;
        engineForce =
          this.peakEngineForce *
          clamp(tune.engineTorqueScale, 0.6, 1.5) *
          (isSport || isDrift ? 1.12 : 1.04) *
          params.throttle;
        if (!isFwd) {
          // Hold front axle while freeing the rear to smoke tires / pivot into a donut
          const holdBias = Math.max(params.brake, params.handbrake ? 0.55 : 0.78);
          brakeFront = this.baseBrakeFront * holdBias * 1.18 * (1.0 - donutIntent * 0.58);
          brakeRear = 0;
        } else {
          brakeFront = 0;
          brakeRear = this.baseBrakeRear * Math.max(params.brake, 0.75) * 2.4;
        }
      } else if (params.handbrake) {
        brakeRear = Math.max(brakeRear, this.baseHandbrake * tune.handbrakePowerScale);
      }
    }

    // EBD + Cornering Brake Control (CBC): shift balance forward under heavy braking & trim rear brake in turns/slip
    const absSlipDegNow = Math.abs((Math.atan2(curLatVel, Math.max(2.0, absSpd)) * 180) / Math.PI);
    const ebdRearScale = clamp(1.0 - shapedBrake * 0.56 * ebdScale, 0.25, 1.0);
    const cbcSteerScale = clamp(1.0 - Math.abs(steerAngle) * 1.85, 0.25, 1.0);
    const cbcSlipScale =
      !params.handbrake && absSpd > 3.5 && absSlipDegNow > 0.8
        ? clamp(1.0 - (absSlipDegNow - 0.8) / 5.5, 0.12, 1.0)
        : 1.0;
    const cbcScale = ebdRearScale * cbcSteerScale * cbcSlipScale;

    // Continuous axle-paired ABS: preserves front steering authority and releases rear early so rear never locks first
    const absWave = 0.94 + 0.06 * Math.sin(this.absPhase);
    const frontMaxSkid = Math.max(this.prevWheelSkid[0], this.prevWheelSkid[1]);
    const rearMaxSkid = Math.max(this.prevWheelSkid[2], this.prevWheelSkid[3]);
    const absFrontRaw =
      !burnoutDriveActive && brakeFront > 0 && absSpd > 2.5 && frontMaxSkid > 0.12
        ? clamp(1.0 - (frontMaxSkid - 0.12) * 0.72 * absStrengthScale, 0.35, 1.0) * absWave
        : 1.0;
    const absRearRaw =
      !params.handbrake && !burnoutDriveActive && brakeRear > 0 && absSpd > 2.5 && rearMaxSkid > 0.08
        ? clamp(1.0 - (rearMaxSkid - 0.08) * 1.25 * absStrengthScale, 0.10, 1.0) * absWave
        : 1.0;
    const absFrontScale = absStrengthScale > 0.01 ? absFrontRaw : 1.0;
    const absRearScale = absStrengthScale > 0.01 ? absRearRaw : 1.0;

    // eLSD torque vectoring & progressive corner-exit traction control (relaxed during burnouts/donuts/launches)
    let exitTcScale = 1.0;
    const suppressTc = burnoutDriveActive || donutIntent > 0.10 || lowSpdPowerSpin > 0.35;
    if (engineForce > 0 && !params.handbrake && !suppressTc && absSpd > 2.5) {
      const drivenSkid = Math.max(this.frontSplit * frontMaxSkid, (1 - this.frontSplit) * rearMaxSkid);
      const tcFactor =
        clamp(1.15 - clamp(tune.launchWheelspinScale, 0, 1.6) * 0.55, 0.25, 1.1) *
        clamp(tune.stabilityControl, 0.2, 1.5);
      if (isDrift) {
        const driftExitThresh = 33.0 * clamp(tune.maxDriftAngleScale, 0.6, 1.6);
        if (curSlipDeg > driftExitThresh) {
          exitTcScale = clamp(
            1.0 - (curSlipDeg - driftExitThresh) * 0.022 * clamp(tune.stabilityControl, 0.2, 1.5),
            0.66,
            1.0,
          );
        }
      } else if (drivenSkid > 0.20 || curSlipDeg > 11.0) {
        const slipPenalty = Math.max(0, drivenSkid - 0.20) * 0.45 + Math.max(0, curSlipDeg - 11.0) * 0.018;
        exitTcScale = clamp(1.0 - slipPenalty * tcFactor, 0.54, 1.0);
      }
    }
    const finalDriveForce = engineForce * exitTcScale;
    const activeFrontSplit = burnoutDriveActive
      ? (isFwd ? 1.0 : 0.0)
      : clamp(this.frontSplit + driveBiasOffset, 0.0, 1.0);
    const frontLShare =
      finalDriveForce > 0
        ? clamp(wheelTraction[0] / Math.max(0.01, wheelTraction[0] + wheelTraction[1]), 0.34, 0.66)
        : 0.5;
    const rearLShare =
      finalDriveForce > 0
        ? clamp(wheelTraction[2] / Math.max(0.01, wheelTraction[2] + wheelTraction[3]), 0.34, 0.66)
        : 0.5;

    this.vehicle.applyEngineForce(finalDriveForce * activeFrontSplit * frontLShare, 0);
    this.vehicle.applyEngineForce(finalDriveForce * activeFrontSplit * (1 - frontLShare), 1);
    this.vehicle.applyEngineForce(finalDriveForce * (1 - activeFrontSplit) * rearLShare, 2);
    this.vehicle.applyEngineForce(finalDriveForce * (1 - activeFrontSplit) * (1 - rearLShare), 3);

    this.vehicle.setBrake(brakeFront * 0.5 * absFrontScale, 0);
    this.vehicle.setBrake(brakeFront * 0.5 * absFrontScale, 1);
    this.vehicle.setBrake(
      (params.handbrake || burnoutDriveActive ? brakeRear : brakeRear * cbcScale * absRearScale) * 0.5,
      2,
    );
    this.vehicle.setBrake(
      (params.handbrake || burnoutDriveActive ? brakeRear : brakeRear * cbcScale * absRearScale) * 0.5,
      3,
    );

    // 6. Aero drag, downforce, physical anti-roll bars, roll/pitch damping, curb rumble & surface drag
    this.carBody.clearForces();
    if (vSq > 1.0) {
      const dragScale = (1.0 - clamp(params.draftFactor, 0, 0.6) * 0.35) * aeroDragScale;
      const aeroDrag = 0.38 * vSq * dragScale;
      const downforceCoeff = this.isNpc
        ? this.isOffroad ? 1.05 : 2.15
        : this.isOffroad ? 0.35 : this.spec.id === 'porsche_911' ? 0.85 : 0.55;
      const downforce = Math.min(this.spec.mass * 12.0 * Math.max(1.0, downforceScale), downforceCoeff * vSq * downforceScale);
      const dirSign = curFwdSpd >= 0 ? -1 : 1;
      this.tmpVec.setValue(bodySinY * aeroDrag * dirSign, -downforce, bodyCosY * aeroDrag * dirSign);
      this.carBody.applyCentralForce(this.tmpVec);
    }

    // Physical anti-roll bars (front axle: 0=L, 1=R; rear axle: 2=L, 3=R)
    const suspScale = clamp(tune.suspensionStiffnessScale, 0.65, 1.45);
    const maxArbForce = this.spec.mass * 4.5;
    for (let axle = 0; axle < 2; axle++) {
      const axleArbScale = axle === 0 ? arbFrontScale : arbRearScale;
      if (axleArbScale <= 0.01) continue;
      const idxL = axle * 2;
      const idxR = idxL + 1;
      const deltaComp = wheelCompression[idxL] - wheelCompression[idxR];
      if (Math.abs(deltaComp) < 0.0005) continue;
      const arbK =
        (axle === 0 ? this.frontArbStiffness : this.rearArbStiffness * (isDrift ? 1.08 : 1.0)) *
        suspScale *
        axleArbScale;
      const arbForce = clamp(deltaComp * arbK, -maxArbForce * Math.max(1.0, axleArbScale), maxArbForce * Math.max(1.0, axleArbScale));
      const lxOff = this.wheelLocalX[idxL];
      const lzOff = this.wheelLocalZ[idxL];
      const rxOff = this.wheelLocalX[idxR];
      const rzOff = this.wheelLocalZ[idxR];

      // Compressed side gets pushed UP (+arbForce), extended side pulled DOWN (-arbForce)
      this.tmpForceVec.setValue(buX * arbForce, buY * arbForce, buZ * arbForce);
      this.tmpRelPosVec.setValue(
        blX * lxOff + curFx * lzOff,
        blY * lxOff + curFy * lzOff,
        blZ * lxOff + curFz * lzOff,
      );
      this.carBody.applyForce(this.tmpForceVec, this.tmpRelPosVec);

      this.tmpForceVec.setValue(-buX * arbForce, -buY * arbForce, -buZ * arbForce);
      this.tmpRelPosVec.setValue(
        blX * rxOff + curFx * rzOff,
        blY * rxOff + curFy * rzOff,
        blZ * rxOff + curFz * rzOff,
      );
      this.carBody.applyForce(this.tmpForceVec, this.tmpRelPosVec);
    }

    // Chassis roll & pitch angular-rate damping for fast chicane & bump composure
    {
      const avX = curAvObj.x();
      const avY = curAvObj.y();
      const avZ = curAvObj.z();
      const rollRate = avX * curFx + avY * curFy + avZ * curFz;
      const pitchRate = avX * blX + avY * blY + avZ * blZ;
      const rollDampTorque = clamp(
        -rollRate * this.spec.mass * 2.1 * 0.85 * suspScale * chassisDampScale,
        -this.spec.mass * 8.0 * Math.max(1.0, chassisDampScale),
        this.spec.mass * 8.0 * Math.max(1.0, chassisDampScale),
      );
      const pitchDampTorque = clamp(
        -pitchRate * this.spec.mass * 1.45 * 0.85 * suspScale * chassisDampScale,
        -this.spec.mass * 7.0 * Math.max(1.0, chassisDampScale),
        this.spec.mass * 7.0 * Math.max(1.0, chassisDampScale),
      );
      if (Math.abs(rollDampTorque) > 0.5 || Math.abs(pitchDampTorque) > 0.5) {
        this.tmpTorqueVec.setValue(
          curFx * rollDampTorque + blX * pitchDampTorque,
          curFy * rollDampTorque + blY * pitchDampTorque,
          curFz * rollDampTorque + blZ * pitchDampTorque,
        );
        this.carBody.applyTorque(this.tmpTorqueVec);
      }
    }

    // Per-wheel serrated curb rumble impulses & asymmetric off-road/curb drag
    this.curbDistPhase = (this.curbDistPhase + absSpd * dt) % 1000;
    const speedFactor = clamp(absSpd / 18.0, 0, 1.0);
    const dragSign = curFwdSpd >= 0 ? -1 : 1;
    for (let i = 0; i < 4; i++) {
      const curb = clamp(params.wheels[i].curbFactor, 0, 1);
      const off = clamp(params.wheels[i].offRoadBlend, 0, 1);
      const dCurb = Math.max(0, curb - this.prevWheelCurb[i]);
      this.prevWheelCurb[i] = curb;

      const rumbleWave = Math.sin(this.curbDistPhase * 15.5 + i * 1.15);
      if (curb > 0.08 && absSpd > 2.0 && curbRumbleScale > 0.01) {
        const vibN =
          (dCurb * 0.48 + curb * (0.08 + 0.10 * rumbleWave)) *
          this.spec.mass *
          clamp(0.28 + 0.72 * speedFactor, 0.25, 1.0) *
          curbRumbleScale;
        this.wheelRumbleTravel[i] = clamp(
          (dCurb * 0.015 + curb * 0.0075 * rumbleWave) * speedFactor * curbRumbleScale,
          -0.025,
          0.032,
        );
        const wx = this.wheelLocalX[i];
        const wz = this.wheelLocalZ[i];
        this.tmpForceVec.setValue(buX * vibN, buY * vibN, buZ * vibN);
        this.tmpRelPosVec.setValue(
          blX * wx + curFx * wz,
          blY * wx + curFy * wz,
          blZ * wx + curFz * wz,
        );
        this.carBody.applyForce(this.tmpForceVec, this.tmpRelPosVec);
      } else {
        this.wheelRumbleTravel[i] = damp(this.wheelRumbleTravel[i], 0, 18.0, dt);
      }

      const surfDrag =
        (off * (this.isOffroad ? 0.36 : 1.05) * offroadDragScale + curb * 0.14 * curbRumbleScale) *
        this.spec.mass *
        (absSpd * 0.042);
      if (surfDrag > 1.0 && absSpd > 1.5) {
        const wx = this.wheelLocalX[i];
        const wz = this.wheelLocalZ[i];
        this.tmpForceVec.setValue(
          bodySinY * surfDrag * dragSign,
          0,
          bodyCosY * surfDrag * dragSign,
        );
        this.tmpRelPosVec.setValue(
          blX * wx + curFx * wz,
          blY * wx + curFy * wz,
          blZ * wx + curFz * wz,
        );
        this.carBody.applyForce(this.tmpForceVec, this.tmpRelPosVec);
      }
    }

    // Donut / zerinho power-oversteer yaw impulse at rest or low speed when steering under strong throttle
    if (donutIntent > 0.03 && !isFwd) {
      const targetDonutYaw =
        Math.sign(this.steerState) *
        (isRwd ? 2.55 : 2.10) *
        (isDrift ? 1.18 : 1.0) *
        (0.55 + 0.45 * donutIntent);
      const yawErr = targetDonutYaw - curAvY;
      const alignDir = Math.sign(this.steerState);
      if (yawErr * alignDir > 0) {
        const donutGain = (isRwd ? 4.8 : 3.9) * donutIntent * (burnoutDriveActive ? 1.15 : 1.0);
        const donutTorque = clamp(
          yawErr * this.spec.mass * donutGain,
          -this.spec.mass * 10.5,
          this.spec.mass * 10.5,
        );
        if (Math.abs(donutTorque) > 1.0) {
          this.tmpTorqueVec.setValue(0, donutTorque, 0);
          this.carBody.applyTorque(this.tmpTorqueVec);
        }
      }
    }

    // Physically bounded ESC, braking yaw stabilization & progressive drift-angle envelope
    const isActivelyBraking =
      !params.handbrake && !burnoutDriveActive && (shapedBrake > 0.04 || params.brake > 0.04);
    const inDonutOrBurnout = burnoutDriveActive || donutIntent > 0.14;
    if (!params.handbrake && !inDonutOrBurnout && absSpd > (isActivelyBraking ? 2.2 : 6.0)) {
      const brakingBoost = isActivelyBraking ? (isDrift ? 1.55 : 2.15) : 1.0;
      const stabScale = clamp(tune.stabilityControl, 0.20, 1.5);
      const escGain =
        (isDrift ? 0.34 : isSport ? 0.65 : 0.80) *
        brakingBoost *
        stabScale;

      if (escGain > 0.02) {
        const highSpdEscTrim = this.isNpc ? 1.0 : 1.0 - clamp((absSpd - 20.0) / 45.0, 0, 0.20);
        const maxPhysLatG =
          (isDrift ? 11.8 : isSport ? 13.8 : 12.6) *
          (this.isNpc ? 1.0 : 0.72) *
          clamp(tune.lateralGripScale, 0.7, 1.4) *
          (isActivelyBraking ? 0.85 : 1.0) *
          highSpdEscTrim;
        const maxPhysYaw = maxPhysLatG / Math.max(4.0, absSpd);
        const kinYaw = (curFwdSpd * Math.tan(steerAngle)) / this.spec.wheelbase;
        const desiredYaw = clamp(kinYaw, -maxPhysYaw, maxPhysYaw);
        const excessYaw = curAvY - desiredYaw;
        let torqY = 0;

        // Low/mid-speed turn-in assist fades out by ~130 km/h so high-speed steering isn't artificially boosted
        const turnAssistFade = this.isNpc ? 1.0 : clamp(1.0 - (absSpd - 14.0) / 22.0, 0, 1);
        if (
          !isDrift &&
          turnAssistFade > 0.01 &&
          Math.abs(steerAngle) > 0.02 &&
          !isActivelyBraking &&
          Math.abs(curAvY) < Math.abs(desiredYaw)
        ) {
          torqY += (desiredYaw - curAvY) * this.spec.mass * 1.15 * escGain * turnAssistFade;
        }

        // Smooth proportional yaw-rate stabilization; scale yaw deadband with speed so high-speed G stays bounded
        const speedYawWindow = this.isNpc ? 1.0 : clamp(15.0 / Math.max(8.0, absSpd), 0.22, 1.0);
        const excessYawThreshold =
          (isActivelyBraking
            ? (isDrift ? 0.18 : 0.04)
            : (isDrift ? 0.54 : 0.18)) * speedYawWindow;
        const driftKinFade =
          isDrift && !isActivelyBraking ? 1.0 - clamp((curSlipDeg - 10.0) / 14.0, 0, 0.65) : 1.0;
        if (Math.abs(excessYaw) > excessYawThreshold) {
          const excessOver = excessYaw - Math.sign(excessYaw) * excessYawThreshold;
          torqY -=
            excessOver *
            this.spec.mass *
            (isActivelyBraking ? 4.8 : isDrift ? 1.55 : 3.2) *
            driftKinFade *
            escGain;
        }

        // Continuous slip-aware yaw momentum damping in drift so angle opens smoothly without snapping
        if (isDrift && !isActivelyBraking && curSlipDeg > 7.5) {
          const slideDampBlend = clamp((curSlipDeg - 7.5) / 22.0, 0, 1);
          const isOpeningSlide = curAvY * curSlipRad < -0.02;
          const yawMomentumDamp = (isOpeningSlide ? 2.15 : 1.25) * slideDampBlend * stabScale;
          torqY -= curAvY * this.spec.mass * yawMomentumDamp;
        }

        if (isDrift && !isActivelyBraking) {
          // Progressive drift-angle envelope: gently cushions beyond 29 deg, firmly catches near 42 deg
          const driftAngleScale = clamp(tune.maxDriftAngleScale, 0.6, 1.6);
          const softDriftDeg = 29.0 * driftAngleScale;
          const hardDriftDeg = 42.0 * driftAngleScale;
          if (curSlipDeg > softDriftDeg) {
            const softNorm = clamp(
              (curSlipDeg - softDriftDeg) / Math.max(4.0, hardDriftDeg - softDriftDeg),
              0,
              1,
            );
            const hardOver = Math.max(0, curSlipDeg - hardDriftDeg) / 10.0;
            const envStrength = softNorm * softNorm * 1.15 + clamp(hardOver, 0, 1.6) * 2.2;
            torqY += Math.sign(curSlipRad) * envStrength * this.spec.mass * 3.8 * stabScale;
          }
        } else {
          const maxDriftDeg = isActivelyBraking
            ? (isDrift ? 16.0 : 4.0)
            : isSport
              ? 14.0
              : 10.0;
          if (curSlipDeg > maxDriftDeg) {
            torqY +=
              Math.sign(curSlipRad) *
              clamp((curSlipDeg - maxDriftDeg) / 7.0, 0, 1.8) *
              this.spec.mass *
              (isActivelyBraking ? 9.8 : 6.8) *
              escGain;
          }
        }

        const maxEscTorque = this.spec.mass * (isActivelyBraking ? 14.0 : 12.0);
        torqY = clamp(torqY, -maxEscTorque, maxEscTorque);
        if (Math.abs(torqY) > 1.0) {
          this.tmpTorqueVec.setValue(0, torqY, 0);
          this.carBody.applyTorque(this.tmpTorqueVec);
        }
      }
    }

    // 7. Step isolated Bullet Physics world at high-precision 1/120s fixed timestep
    this.carBody.activate(true);
    const fixedStep = 1 / 120;
    const maxSubSteps = clamp(Math.ceil(dt / fixedStep) + 1, 2, 8);
    this.world.stepSimulation(dt, maxSubSteps, fixedStep);

    // 8. Read back Bullet rigid-body & wheel state (grounded chassis, no rollovers/flight)
    const postTrans = this.vehicle.getChassisWorldTransform();
    const postOrigin = postTrans.getOrigin();
    const postRot = postTrans.getRotation();
    const postLvObj = this.carBody.getLinearVelocity();
    const postAvObj = this.carBody.getAngularVelocity();

    const qx = postRot.x();
    const qy = postRot.y();
    const qz = postRot.z();
    const qw = postRot.w();
    const bfX = 2 * (qx * qz + qw * qy);
    const bfY = 2 * (qy * qz - qw * qx);
    const bfZ = 1 - 2 * (qx * qx + qy * qy);
    const postBlY = 2 * (qx * qy + qw * qz);

    const fHoriz = Math.hypot(bfX, bfZ);
    let bodyYawSin = sinY;
    let bodyYawCos = cosY;
    if (fHoriz > 0.12) {
      bodyYawSin = bfX / fHoriz;
      bodyYawCos = bfZ / fHoriz;
    }

    const plvX = postLvObj.x();
    const plvZ = postLvObj.z();
    const rawSpeed = plvX * bodyYawSin + plvZ * bodyYawCos;
    const rawLatVel = plvX * bodyYawCos - plvZ * bodyYawSin;
    const speed = clamp(rawSpeed, -params.maxReverseSpeedMps, params.speedLimitMps);
    const latVel = clamp(rawLatVel, -42, 42);
    const yawRate = clamp(postAvObj.y(), -5.5, 5.5);

    const longAccel = (speed - this.lastSpeed) / dt;
    const latAccel = (latVel - this.lastLatVel) / dt;
    this.lastSpeed = speed;
    this.lastLatVel = latVel;

    // 4-wheel contact, true skid/slip telemetry & travel
    let travelSum = 0;
    let maxSkidDrop = 0;
    let drivenSkidSum = 0;
    let drivenSkidWeight = 0;
    let brakeLockMax = 0;
    let contactCount = 0;
    const torqueRatioNow = clamp(
      Math.max(0, engineForce) / Math.max(1, this.peakEngineForce),
      0,
      1.3,
    );

    for (let i = 0; i < 4; i++) {
      this.vehicle.updateWheelTransform(i, true);
      const wi = this.vehicle.getWheelInfo(i);
      const ri = wi.get_m_raycastInfo();
      const hasContact =
        ri.get_m_isInContact() ||
        wi.get_m_wheelsSuspensionForce() > 0.01 ||
        Boolean(ri.get_m_groundObject());
      if (hasContact) contactCount++;
      const sLen = hasContact ? ri.get_m_suspensionLength() : this.currentRestLen;
      const travel = clamp(
        this.currentEqLen - sLen + (hasContact ? this.wheelRumbleTravel[i] : 0),
        -0.26,
        0.26,
      );
      const skidInfo = hasContact ? clamp(1 - wi.get_m_skidInfo(), 0, 1) : 0;
      this.prevWheelSkid[i] = skidInfo;

      const isFront = i < 2;
      const axleDriveShare = isFront ? activeFrontSplit : 1 - activeFrontSplit;
      const wheelBrakeDemand = isFront
        ? brakeFront / Math.max(1, targetBrakeFront)
        : brakeRear / Math.max(1, targetBrakeRear);

      if (hasContact && axleDriveShare > 0.05) {
        const off = clamp(params.wheels[i].offRoadBlend, 0, 1);
        const launchDemand =
          params.throttle > 0.15 && torqueRatioNow > 0.25
            ? clamp(
                (torqueRatioNow * (0.45 + 0.55 * off) - 0.36) *
                  clamp(tune.launchWheelspinScale + 0.45, 0.2, 1.5),
                0,
                0.75,
              )
            : 0;
        const burnoutSpinVal = burnoutDriveActive
          ? clamp(0.72 + params.throttle * 0.28, 0, 1)
          : 0;
        const powerSpinVal = clamp(lowSpdPowerSpin * 0.92 + donutIntent * 0.30, 0, 1);
        const wheelSpinVal = Math.max(
          skidInfo * (params.throttle > 0.15 ? 1 : 0),
          launchDemand,
          burnoutSpinVal,
          powerSpinVal,
        );
        drivenSkidSum += wheelSpinVal * axleDriveShare;
        drivenSkidWeight += axleDriveShare;
      }

      const handbrakeWheelLock =
        !isFront && params.handbrake && !burnoutDriveActive && Math.abs(speed) > 1.5 ? 0.92 : 0;
      const serviceBrakeLock =
        !burnoutDriveActive && hasContact && wheelBrakeDemand > 0.25 && Math.abs(speed) > 2.5
          ? clamp(skidInfo * 0.85 + wheelBrakeDemand * 0.18, 0, 0.72)
          : 0;
      const wheelLock = Math.max(handbrakeWheelLock, serviceBrakeLock);
      if (wheelLock > brakeLockMax) brakeLockMax = wheelLock;

      const baseOmega = speed / Math.max(0.18, this.wheelRadii[i]);
      let omega: number;
      if (hasContact) {
        const burnoutOmegaBonus = burnoutDriveActive && axleDriveShare > 0.05 ? 36.0 * params.throttle : 0;
        const launchOmegaBonus =
          !burnoutDriveActive && axleDriveShare > 0.05
            ? lowSpdPowerSpin * 26.0 * params.throttle
            : 0;
        const spinBonus =
          params.throttle > 0.1 && axleDriveShare > 0.05
            ? (skidInfo * 10 + torqueRatioNow * 5.5 * params.throttle) * axleDriveShare +
              burnoutOmegaBonus +
              launchOmegaBonus
            : 0;
        const lockFactor = 1.0 - wheelLock * 0.78;
        omega = baseOmega * lockFactor + spinBonus;
      } else {
        omega =
          this.wheelOmegaOut[i] * Math.exp(-1.8 * dt) +
          (params.throttle > 0.1 && axleDriveShare > 0.05 ? params.throttle * 14 * dt : 0);
      }

      this.wheelOmegaOut[i] = Number.isFinite(omega) ? omega : 0;
      this.wheelTravelOut[i] = Number.isFinite(travel) ? travel : 0;
      this.wheelContactOut[i] = hasContact;
      travelSum += this.wheelTravelOut[i];
      if (skidInfo > maxSkidDrop) maxSkidDrop = skidInfo;
    }

    const wheelspinSlip = clamp(
      drivenSkidWeight > 0 ? drivenSkidSum / drivenSkidWeight : 0,
      0,
      1,
    );

    // True axle lateral velocity & tire slip angles (using chassis yawRate + axle arm + steerAngle)
    const vLongMin = Math.max(2.2, Math.abs(speed));
    const vLatFront = latVel + yawRate * this.spec.frontTireZ;
    const vLatRear = latVel + yawRate * this.spec.rearTireZ;
    const frontVelAngle = Math.atan2(vLatFront, vLongMin);
    const rearVelAngle = Math.atan2(vLatRear, vLongMin);
    const frontSlipRad = Math.abs(frontVelAngle - (speed >= -0.5 ? steerAngle : -steerAngle));
    const rearSlipRad = Math.abs(rearVelAngle);

    // RPM derived from Bullet gear, speed & driven wheelspin (revs freely during burnouts/donuts)
    const gIdx = clamp(Math.abs(this.gear) - 1, 0, numGears - 1);
    const gMax =
      this.gear === -1
        ? Math.max(10, params.maxReverseSpeedMps)
        : (gearMaxSpeeds[gIdx] ?? topSpeedLimit) * topSpeedScale;
    const burnoutRpmFloor =
      burnoutDriveActive
        ? 0.56 + params.throttle * 0.42
        : wheelspinSlip > 0.25 && params.throttle > 0.25
          ? wheelspinSlip * params.throttle * 0.78
          : 0;
    const rpmRatio =
      this.gear === 0 || params.revBlip
        ? params.revBlip ? 0.85 : clamp(params.throttle * 0.78, 0, 0.9)
        : clamp(
            Math.max(
              burnoutRpmFloor,
              0.14 +
                0.84 * (Math.abs(speed) / Math.max(1, gMax)) +
                wheelspinSlip * 0.24 +
                params.throttle * 0.05,
            ),
            0.14,
            1.0,
          );
    const targetRpm = 840 + rpmRatio * 5900;
    this.rpm = damp(this.rpm, targetRpm, burnoutDriveActive ? 14.5 : 12.0, dt);

    const cy = postOrigin.y();
    const heaveOffset = clamp(cy - expectedBodyY, -0.2, 0.24);
    const relPitch = Math.asin(clamp(-bfY, -0.35, 0.35)) - Math.asin(clamp(-fy, -0.35, 0.35));
    const relRoll = Math.asin(clamp(postBlY, -0.35, 0.35)) - Math.asin(clamp(ly, -0.35, 0.35));

    const res = this.result;
    res.speed = speed;
    res.latVel = latVel;
    res.yawRate = yawRate;
    res.longAccel = clamp(longAccel, -35, 35);
    res.latAccel = clamp(latAccel, -35, 35);
    res.rpm = this.rpm;
    res.gear = this.gear;
    res.pitchRad = clamp(relPitch, -0.14, 0.14);
    res.rollRad = clamp(relRoll, -0.16, 0.16);
    res.heaveOffset = heaveOffset + travelSum * 0.02;
    res.wheelspinSlip = wheelspinSlip;
    res.slipRatio = clamp(Math.max(wheelspinSlip, maxSkidDrop), 0, 1);
    res.slipAngleFront = clamp(contactCount > 0 ? frontSlipRad / 0.42 : 0, 0, 1);
    res.slipAngleRear = clamp(contactCount > 0 ? rearSlipRad / 0.42 : 0, 0, 1);
    res.brakeLock = clamp(brakeLockMax, 0, 1);
    return res;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const A = this.A;
    try {
      this.world.removeAction(this.vehicle);
      this.world.removeRigidBody(this.carBody);
      this.world.removeRigidBody(this.floorBody);
      A.destroy(this.vehicle);
      A.destroy(this.raycaster);
      A.destroy(this.tuning);
      A.destroy(this.carBody);
      A.destroy(this.chassisMotionState);
      A.destroy(this.chassisCompound);
      A.destroy(this.chassisBoxShape);
      A.destroy(this.floorBody);
      A.destroy(this.floorMotionState);
      A.destroy(this.floorShape);
      A.destroy(this.world);
      A.destroy(this.solver);
      A.destroy(this.broadphase);
      A.destroy(this.dispatcher);
      A.destroy(this.collisionConfig);
      A.destroy(this.tmpTransform);
      A.destroy(this.tmpVec);
      A.destroy(this.tmpTorqueVec);
      A.destroy(this.tmpForceVec);
      A.destroy(this.tmpRelPosVec);
      A.destroy(this.tmpQuat);
      A.destroy(this.tmpZero);
    } catch {
      // Ignore teardown errors during hot reload / rapid car switches
    }
  }
}
