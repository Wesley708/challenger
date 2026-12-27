import AmmoWasmFactory from 'ammojs-typed/wasm';
import type AmmoTypes from 'ammojs-typed/wasm';
import ammoWasmUrl from 'ammojs-typed/ammo.wasm.wasm?url';
import type {
  CarHandlingTuning,
  DriveMode,
  TransmissionMode,
  VehicleSpec,
} from '../vehicles/vehicleSpecs';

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
      return 'awd';
    case 'challenger':
    case 'porsche_911':
    default:
      return 'rwd';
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
  private readonly frontSplit: number;
  private readonly peakEngineForce: number;
  private readonly baseBrakeFront: number;
  private readonly baseBrakeRear: number;
  private readonly baseHandbrake: number;
  private readonly wheelRadii: [number, number, number, number];
  private readonly wheelMaxTravelCm: number;

  private lastSpeed = 0;
  private lastLatVel = 0;
  private steerState = 0;
  private gear = 1;
  private rpm = 840;
  private shiftCooldown = 0;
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
    this.baseSuspStiffness = this.isOffroad ? 28 : isSuv ? 38 : 42;
    const expectedSag = (9.81 * 0.25) / this.baseSuspStiffness;
    this.wheelEqLen = Math.max(0.14, this.wheelRestLen - expectedSag);

    const comOffsetY = this.isOffroad ? 0.08 : isSuv ? 0.06 : 0.04;
    this.wheelAttachY = comOffsetY - 0.14;
    this.restBodyAboveGround = this.wheelRadiusAvg + this.wheelEqLen - this.wheelAttachY;
    this.baseRollInfluence = this.isOffroad ? 0.16 : isSuv ? 0.13 : 0.1;

    // +20% extra steering headroom so high-speed cornering isn't clipped early
    this.baseFrontSteerRad = (clamp(spec.maxSteerDeg * 1.68, 48, 64) * Math.PI) / 180;
    this.frontSplit = this.drivetrain === 'fwd' ? 0.65 : this.drivetrain === 'awd' ? 0.44 : 0.32;
    this.wheelRadii = [spec.frontRadius, spec.frontRadius, spec.rearRadius, spec.rearRadius];
    this.wheelMaxTravelCm = (this.isOffroad ? 0.44 : 0.32) * 100;

    // Calibrated across the garage (+15% acceleration boost in Ammo engine)
    const rawAccel = Math.max(13.5, spec.gearTorque[0] ?? 14.5);
    const accelMult =
      this.isOffroad ? 0.42 :
      isSuv ? 0.54 :
      spec.id === 'i30' ? 0.54 :
      0.56;
    this.peakEngineForce = spec.mass * rawAccel * accelMult * 1.15;
    this.baseBrakeFront = spec.mass * 0.22;
    this.baseBrakeRear = spec.mass * 0.08;
    this.baseHandbrake = spec.mass * 0.32;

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

    const startY = this.restBodyAboveGround;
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
    this.carBody.setDamping(0.015, 0.14);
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
    this.tuning.set_m_maxSuspensionForce(spec.mass * 38);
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
        this.wheelRestLen,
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
      wi.set_m_maxSuspensionForce(spec.mass * 38);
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
    const targetBodyY = avgGroundY + this.restBodyAboveGround;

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
    this.gear = 1;
    this.rpm = 840;
    this.shiftCooldown = 0;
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

    // 2. Keep chassis XZ & ground-relative height synced without rollover tilt
    const preTrans = this.carBody.getWorldTransform();
    const preOrigin = preTrans.getOrigin();
    const curX = preOrigin.x();
    const curY = preOrigin.y();
    const curZ = preOrigin.z();
    const expectedBodyY = params.avgGroundY + this.restBodyAboveGround;
    const xzDrift = Math.hypot(params.posX - curX, params.posZ - curZ);
    const yDrift = Math.abs(expectedBodyY - curY);
    if (xzDrift > 0.04 || yDrift > 0.45) {
      this.tmpVec.setValue(
        params.posX,
        yDrift > 0.45 ? clamp(curY, expectedBodyY - 0.45, expectedBodyY + 0.45) : curY,
        params.posZ,
      );
      preTrans.setOrigin(this.tmpVec);
      this.carBody.setWorldTransform(preTrans);
      this.chassisMotionState.setWorldTransform(preTrans);
    }

    // Read Bullet's live basis & velocities
    const preRot = preTrans.getRotation();
    const pqx = preRot.x();
    const pqy = preRot.y();
    const pqz = preRot.z();
    const pqw = preRot.w();
    const curFx = 2 * (pqx * pqz + pqw * pqy);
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

    // 3. Responsive steering smoothing & +20% cornering authority
    const isDrift = params.driveMode === 'drift' && !this.isNpc;
    const isSport = params.driveMode === 'sport';
    const rawSteer = clamp(params.steerInput, -1, 1);
    const linW = clamp(tune.steerLinearity, 0.15, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linW * Math.abs(rawSteer) + (1 - linW) * rawSteer * rawSteer);
    const steerRate = (Math.abs(rawSteer) < 0.05 ? 23.0 : 20.5) * clamp(tune.steerSpeedScale, 0.6, 1.6);
    this.steerState = damp(this.steerState, shapedSteer, steerRate, dt);

    const targetLat =
      (isDrift ? 27.1 : isSport ? 26.5 : 23.6) * clamp(tune.highSpeedSteerAuthority, 0.65, 1.35);
    const speedExtraFade = clamp(1.0 - absSpd / 55.0, 0.25, 1.0);
    const lockCap =
      absSpd > 4.5 && curFwdSpd >= -0.5
        ? Math.min(
            this.baseFrontSteerRad,
            Math.atan2(this.spec.wheelbase * targetLat, Math.max(1.0, vSq)) +
              (isDrift ? 0.050 : isSport ? 0.034 : 0.029) * speedExtraFade +
              (params.handbrake ? 0.085 * speedExtraFade : 0.0),
          )
        : this.baseFrontSteerRad;
    const steerAngle = clamp(
      this.steerState * lockCap * tune.steerAngleScale,
      -this.baseFrontSteerRad,
      this.baseFrontSteerRad,
    );
    this.vehicle.setSteeringValue(steerAngle, 0);
    this.vehicle.setSteeringValue(steerAngle, 1);

    // 4. Per-wheel suspension, damping, +20% cornering grip & progressive natural drift release
    const curSlipRad = Math.atan2(curLatVel, Math.max(2.0, absSpd));
    const curSlipDeg = Math.abs((curSlipRad * 180) / Math.PI);
    const steerDemand = clamp((Math.abs(this.steerState) - 0.12) / 0.55, 0, 1);
    const slideBlend = clamp((curSlipDeg - 3.5) / 14.0, 0, 1);
    const throttleOverdrive = params.throttle > 0.25 ? clamp((params.throttle - 0.25) / 0.75, 0, 1) : 0;
    const driftInitiate = clamp(
      Math.max(
        steerDemand * (0.45 + 0.55 * throttleOverdrive),
        slideBlend * 0.92,
        params.handbrake ? 1.0 : 0.0,
      ),
      0,
      1,
    );
    const minRearDriftMult = clamp(0.73 / Math.max(0.75, tune.driftSlideScale), 0.62, 0.80);
    const progressiveRearDriftMult = 0.91 - (0.91 - minRearDriftMult) * driftInitiate;

    const suspStiff = this.baseSuspStiffness * clamp(tune.suspensionStiffnessScale, 0.65, 1.45);
    const compDamp = 2 * Math.sqrt(suspStiff) * 0.34;
    const relaxDamp = 2 * Math.sqrt(suspStiff) * 0.46;
    const modeGrip = isDrift ? 1.0 : isSport ? 1.15 : 1.07;
    const baseSlip =
      (this.isOffroad ? 3.19 : 3.60) *
      clamp(0.95 + (tune.lateralGripScale - 1.0) * 0.35, 0.8, 1.35) *
      modeGrip;

    for (let i = 0; i < 4; i++) {
      const off = clamp(params.wheels[i].offRoadBlend, 0, 1);
      const offMult = 1.0 - off * (1.0 - clamp(this.spec.offRoadRetention * tune.offRoadGripScale, 0.52, 0.98));
      const axleBias = i < 2 ? (isDrift ? 1.12 : 1.14) : 1.0;
      const rearDriftMult = isDrift && i >= 2 ? progressiveRearDriftMult : 1.0;
      const wi = this.vehicle.getWheelInfo(i);
      wi.set_m_suspensionStiffness(suspStiff);
      wi.set_m_wheelsDampingCompression(compDamp);
      wi.set_m_wheelsDampingRelaxation(relaxDamp);
      wi.set_m_frictionSlip(baseSlip * offMult * axleBias * rearDriftMult);
      wi.set_m_rollInfluence(this.baseRollInfluence * (isDrift ? 1.03 : 1.0));
    }

    // 5. Independent Gearbox, Engine Force, Brake & Reverse
    const numGears = this.spec.gearRatios.length;
    const gearMaxSpeeds = this.spec.gearMaxSpeeds;
    const topSpeedLimit = params.speedLimitMps;
    let engineForce = 0;
    let brakeFront = 0;
    let brakeRear = 0;

    {
      const isAuto = params.transmissionMode === 'auto';
      if (isAuto) {
        if (params.brake > 0.04 && params.throttle < 0.04 && curFwdSpd <= 0.6) {
          this.gear = -1;
          const revRatio = clamp(-curFwdSpd / Math.max(1, params.maxReverseSpeedMps), 0, 1);
          engineForce = -this.peakEngineForce * 0.65 * (1.0 - 0.72 * revRatio) * params.brake;
        } else if (params.throttle > 0.04 && curFwdSpd < -0.6) {
          brakeFront = this.baseBrakeFront * tune.brakeForceScale * params.throttle;
          brakeRear = this.baseBrakeRear * tune.brakeForceScale * params.throttle;
        } else if (params.brake > 0.04 && curFwdSpd > 0.6 && !params.handbrake) {
          brakeFront = this.baseBrakeFront * tune.brakeForceScale * params.brake;
          brakeRear = this.baseBrakeRear * tune.brakeForceScale * params.brake;
          if (this.gear > 1 && this.shiftCooldown <= 0) {
            for (let g = 1; g <= numGears; g++) {
              if (curFwdSpd < gearMaxSpeeds[g - 1] * 0.74) {
                this.gear = g;
                this.shiftCooldown = 0.22;
                break;
              }
            }
          }
        } else {
          if (this.gear < 1) this.gear = 1;
          if (this.shiftCooldown <= 0) {
            if (this.gear < numGears && curFwdSpd > gearMaxSpeeds[this.gear - 1] * (isSport ? 0.96 : 0.9)) {
              this.gear += 1;
              this.shiftCooldown = 0.22;
            } else if (this.gear > 1 && curFwdSpd < gearMaxSpeeds[this.gear - 2] * 0.72) {
              this.gear -= 1;
              this.shiftCooldown = 0.22;
            }
          }
          const spdRatio = clamp(Math.max(0, curFwdSpd) / Math.max(1, topSpeedLimit), 0, 1.05);
          const gearScale = 1.0 - ((this.gear - 1) / Math.max(1, numGears)) * 0.34;
          const limiter = spdRatio > 0.94 ? clamp((1.0 - spdRatio) / 0.06, 0, 1) : 1.0;
          engineForce =
            this.peakEngineForce *
            clamp(tune.engineTorqueScale, 0.6, 1.5) *
            (isSport ? 1.1 : 1.0) *
            gearScale *
            limiter *
            params.throttle;
        }
      } else {
        this.gear = clamp(params.requestedGear, -1, numGears);
        if (params.brake > 0.04 && !params.handbrake) {
          brakeFront = this.baseBrakeFront * tune.brakeForceScale * params.brake;
          brakeRear = this.baseBrakeRear * tune.brakeForceScale * params.brake;
        } else if (this.gear === -1) {
          const revRatio = clamp(-curFwdSpd / Math.max(1, params.maxReverseSpeedMps), 0, 1);
          engineForce = -this.peakEngineForce * 0.65 * (1.0 - 0.72 * revRatio) * params.throttle;
        } else if (this.gear >= 1) {
          const gMax = gearMaxSpeeds[this.gear - 1] ?? topSpeedLimit;
          const gRatio = clamp(Math.max(0, curFwdSpd) / Math.max(1, gMax), 0, 1.05);
          const limiter = gRatio > 0.94 ? clamp((1.0 - gRatio) / 0.06, 0, 1) : 1.0;
          const gearScale = 1.0 - ((this.gear - 1) / Math.max(1, numGears)) * 0.34;
          engineForce =
            this.peakEngineForce *
            clamp(tune.engineTorqueScale, 0.6, 1.5) *
            gearScale *
            limiter *
            params.throttle;
        }
      }

      if (params.handbrake) {
        brakeRear = Math.max(brakeRear, this.baseHandbrake * tune.handbrakePowerScale);
      }
    }

    const absSlipDegNow = Math.abs((Math.atan2(curLatVel, Math.max(2.0, absSpd)) * 180) / Math.PI);
    const cbcScale =
      !params.handbrake && absSpd > 6.0 && absSlipDegNow > 2.5
        ? clamp(1.0 - (absSlipDegNow - 2.5) / 14.0, 0.35, 1.0)
        : 1.0;

    this.vehicle.applyEngineForce(engineForce * this.frontSplit * 0.5, 0);
    this.vehicle.applyEngineForce(engineForce * this.frontSplit * 0.5, 1);
    this.vehicle.applyEngineForce(engineForce * (1 - this.frontSplit) * 0.5, 2);
    this.vehicle.applyEngineForce(engineForce * (1 - this.frontSplit) * 0.5, 3);

    this.vehicle.setBrake(brakeFront * 0.5, 0);
    this.vehicle.setBrake(brakeFront * 0.5, 1);
    this.vehicle.setBrake((params.handbrake ? brakeRear : brakeRear * cbcScale) * 0.5, 2);
    this.vehicle.setBrake((params.handbrake ? brakeRear : brakeRear * cbcScale) * 0.5, 3);

    // 6. Aero drag, smooth progressive downforce & ESC
    this.carBody.clearForces();
    if (vSq > 1.0) {
      const dragScale = 1.0 - clamp(params.draftFactor, 0, 0.6) * 0.35;
      const aeroDrag = 0.38 * vSq * dragScale;
      const downforce = (this.isOffroad ? 1.05 : 2.05) * vSq;
      const dirSign = curFwdSpd >= 0 ? -1 : 1;
      this.tmpVec.setValue(bodySinY * aeroDrag * dirSign, -downforce, bodyCosY * aeroDrag * dirSign);
      this.carBody.applyCentralForce(this.tmpVec);
    }

    if (!params.handbrake && absSpd > 6.5) {
      const brakingBoost = params.brake > 0.25 ? (isDrift ? 1.2 : 1.45) : 1.0;
      const escGain =
        (isDrift ? 0.34 : isSport ? 0.90 : 0.96) *
        brakingBoost *
        clamp(tune.stabilityControl, 0.15, 1.5);
      const desiredYaw = clamp((curFwdSpd * Math.tan(steerAngle)) / this.spec.wheelbase, -2.55, 2.55);
      const excessYaw = curAvY - desiredYaw;
      let torqY = 0;
      if (Math.abs(steerAngle) > 0.01 && params.brake < 0.2 && Math.abs(curAvY) < Math.abs(desiredYaw)) {
        const allowTurnAssist =
          !isDrift || Math.sign(desiredYaw) === Math.sign(curAvY) || Math.abs(curAvY) < 0.28;
        if (allowTurnAssist) {
          torqY += (desiredYaw - curAvY) * this.spec.mass * (isDrift ? 2.4 : 3.84);
        }
      }
      const excessYawThreshold = isDrift ? 0.48 : 0.14;
      if (Math.abs(excessYaw) > excessYawThreshold) {
        const excessOver = excessYaw - Math.sign(excessYaw) * excessYawThreshold;
        torqY -= excessOver * this.spec.mass * (isDrift ? 2.4 : 5.0) * escGain;
      }
      const slipStartDeg = isDrift ? 29.0 : 7.0;
      if (curSlipDeg > slipStartDeg) {
        torqY +=
          Math.sign(curSlipRad) *
          clamp((curSlipDeg - slipStartDeg) / (isDrift ? 14.0 : 9.0), 0, 1.8) *
          this.spec.mass *
          (isDrift ? 8.0 : 11.0) *
          escGain;
      }
      if (Math.abs(torqY) > 1.0) {
        this.tmpTorqueVec.setValue(0, torqY, 0);
        this.carBody.applyTorque(this.tmpTorqueVec);
      }
    }

    // 7. Step isolated Bullet Physics world
    this.carBody.activate(true);
    const maxSubSteps = dt > 0.022 ? 4 : 2;
    this.world.stepSimulation(dt, maxSubSteps, 1 / 60);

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
    const blY = 2 * (qx * qy + qw * qz);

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

    // 4-wheel contact & travel telemetry
    let travelSum = 0;
    let maxSkidDrop = 0;
    let brakeLockSum = 0;
    let contactCount = 0;
    for (let i = 0; i < 4; i++) {
      this.vehicle.updateWheelTransform(i, true);
      const wi = this.vehicle.getWheelInfo(i);
      const ri = wi.get_m_raycastInfo();
      const hasContact =
        ri.get_m_isInContact() ||
        wi.get_m_wheelsSuspensionForce() > 0.01 ||
        Boolean(ri.get_m_groundObject());
      if (hasContact) contactCount++;
      const sLen = hasContact ? ri.get_m_suspensionLength() : this.wheelRestLen;
      const travel = clamp(this.wheelEqLen - sLen, -0.26, 0.26);
      const omega = hasContact
        ? speed / Math.max(0.18, this.wheelRadii[i])
        : (this.wheelOmegaOut[i] * Math.exp(-1.5 * dt) +
            (params.throttle > 0.1 && i >= 2 ? params.throttle * 14 * dt : 0));
      const skidInfo = hasContact ? clamp(1 - wi.get_m_skidInfo(), 0, 1) : 0;

      this.wheelOmegaOut[i] = Number.isFinite(omega) ? omega : 0;
      this.wheelTravelOut[i] = Number.isFinite(travel) ? travel : 0;
      this.wheelContactOut[i] = hasContact;
      travelSum += this.wheelTravelOut[i];
      if (skidInfo > maxSkidDrop) maxSkidDrop = skidInfo;
      if (hasContact && params.brake > 0.45 && Math.abs(speed) > 4.0) brakeLockSum += 0.22;
    }

    // RPM derived from Bullet gear & driven wheel speed
    const gIdx = clamp(Math.abs(this.gear) - 1, 0, numGears - 1);
    const gMax = this.gear === -1 ? Math.max(10, params.maxReverseSpeedMps) : gearMaxSpeeds[gIdx] ?? topSpeedLimit;
    const rpmRatio =
      this.gear === 0 || params.revBlip
        ? params.revBlip ? 0.85 : clamp(params.throttle * 0.78, 0, 0.9)
        : clamp(0.14 + 0.86 * (Math.abs(speed) / Math.max(1, gMax)) + params.throttle * 0.05, 0.14, 1.0);
    const targetRpm = 840 + rpmRatio * 5900;
    this.rpm = damp(this.rpm, targetRpm, 12.0, dt);

    const cy = postOrigin.y();
    const heaveOffset = clamp(cy - expectedBodyY, -0.2, 0.24);
    const relPitch = Math.asin(clamp(-bfY, -0.35, 0.35)) - Math.asin(clamp(-fy, -0.35, 0.35));
    const relRoll = Math.asin(clamp(blY, -0.35, 0.35)) - Math.asin(clamp(ly, -0.35, 0.35));
    const slipRadAbs = Math.abs(Math.atan2(latVel, Math.max(1.5, Math.abs(speed))));
    const normSlip = clamp(slipRadAbs / 0.45, 0, 1);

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
    res.wheelspinSlip = clamp(
      contactCount > 0 && params.throttle > 0.3 && Math.abs(speed) < 12 ? 0.28 * params.throttle : 0,
      0,
      1,
    );
    res.slipRatio = clamp(Math.max(res.wheelspinSlip, maxSkidDrop), 0, 1);
    res.slipAngleFront = clamp(contactCount > 0 ? normSlip * 0.6 : 0, 0, 1);
    res.slipAngleRear = clamp(contactCount > 0 ? normSlip * (isDrift ? 1.1 : 0.85) : 0, 0, 1);
    res.brakeLock = clamp(brakeLockSum, 0, 1);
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
      A.destroy(this.tmpQuat);
      A.destroy(this.tmpZero);
    } catch {
      // Ignore teardown errors during hot reload / rapid car switches
    }
  }
}
