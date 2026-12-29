import RAPIER from '@dimforge/rapier3d-compat';
import type {
  CarHandlingTuning,
  DriveMode,
  TransmissionMode,
  VehicleSpec,
} from '../vehicles/vehicleSpecs';
import type { EngineNativeParams } from './vehiclePhysicsEngine';

const ROAD_SLAB_HALF_W = 55;
const ROAD_SLAB_HALF_L = 55;
const ROAD_SLAB_HALF_H = 0.5;

// Rapier interaction groups: (memberships << 16) | filter
// Bit 0 = vehicle chassis (player + rivals collide physically with each other)
// Bit 1 = ground road slab (player chassis + wheels collide with road slab)
const COLLISION_GROUP_CHASSIS = (0x0001 << 16) | (0x0001 | 0x0002);
const COLLISION_GROUP_FLOOR = (0x0002 << 16) | 0x0001;

let rapierPromise: Promise<typeof RAPIER> | null = null;
let rapierInstance: typeof RAPIER | null = null;
let rapierError: string | null = null;

export function getRapierModule(): typeof RAPIER | null {
  return rapierInstance;
}

export function getRapierLoadError(): string | null {
  return rapierError;
}

export function isRapierReady(): boolean {
  return rapierInstance !== null;
}

export function ensureRapierReady(): Promise<typeof RAPIER> {
  if (rapierInstance) return Promise.resolve(rapierInstance);
  if (!rapierPromise) {
    rapierPromise = RAPIER.init()
      .then(() => {
        rapierInstance = RAPIER;
        rapierError = null;
        return RAPIER;
      })
      .catch((err) => {
        rapierError = err instanceof Error ? err.message : String(err);
        rapierPromise = null;
        throw err;
      });
  }
  return rapierPromise;
}

export interface RapierWheelInput {
  worldX: number;
  worldZ: number;
  groundY: number;
  offRoadBlend: number;
  curbFactor: number;
}

export interface RapierRivalSyncInput {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  yawRate: number;
  mass: number;
  halfW: number;
  halfH: number;
  halfL: number;
}

export interface RapierRivalImpulse {
  id: number;
  dvx: number;
  dvz: number;
  dYawRate: number;
  contactX: number;
  contactY: number;
  contactZ: number;
  impactSpeed: number;
}

export interface RapierStepParams {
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
  wheels: readonly [RapierWheelInput, RapierWheelInput, RapierWheelInput, RapierWheelInput];
}

export interface RapierStepResult {
  speed: number;
  latVel: number;
  yawRate: number;
  longAccel: number;
  latAccel: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..N
  pitchRad: number;
  rollRad: number;
  /** Full rigid-body quaternion for authentic 3D rollover / roof-sliding / tumbling. */
  bodyQuat: [number, number, number, number];
  /** Vertical offset relative to expected equilibrium ride height (positive = lifted / airborne / flipping). */
  bodyOffsetY: number;
  /** Exact height of Rapier's chassis center above the local ground surface (meters). */
  bodyHeightAboveGround: number;
  /** Equilibrium height of Rapier's chassis center above the visual car origin y=0 (meters). */
  bodyCenterLocalY: number;
  /** True when the chassis is substantially tilted onto its side or upside down. */
  isFlipped: boolean;
  /** True when the car is performing a standing burnout or low-speed donut. */
  isBurnoutOrDonut: boolean;
  /** True when all 4 wheels lost contact with the road slab. */
  isAirborne: boolean;
  /** World-space chassis center displacement caused by Rapier rival collision / roll. */
  deltaPosX: number;
  deltaPosZ: number;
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

interface SharedRivalBody {
  id: number;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  lastVx: number;
  lastVz: number;
  lastYawRate: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  halfW: number;
  halfH: number;
  halfL: number;
  mass: number;
  touchedThisFrame: boolean;
}

// Single reference-counted RAPIER.World shared by all Rapier vehicles & rival proxy bodies
// so cars collide rigidly, bounce, spin, and tip each other inside the same physics solver.
class SharedRapierWorld {
  public readonly R: typeof RAPIER;
  public readonly world: RAPIER.World;
  public refCount = 0;
  public readonly rivals = new Map<number, SharedRivalBody>();
  public readonly pendingImpulses: RapierRivalImpulse[] = [];

  constructor(R: typeof RAPIER) {
    this.R = R;
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.integrationParameters.dt = 1 / 60;
  }

  public syncRivals(inputs: readonly RapierRivalSyncInput[]): void {
    for (const r of this.rivals.values()) {
      r.touchedThisFrame = false;
    }

    for (let i = 0; i < inputs.length; i++) {
      const inp = inputs[i];
      let slot = this.rivals.get(inp.id);
      if (!slot) {
        const body = this.world.createRigidBody(
          this.R.RigidBodyDesc.dynamic()
            .setTranslation(inp.x, inp.y + inp.halfH + 0.18, inp.z)
            .setRotation({ x: 0, y: Math.sin(inp.yaw * 0.5), z: 0, w: Math.cos(inp.yaw * 0.5) })
            .setGravityScale(0)
            .setLinearDamping(0.05)
            .setAngularDamping(0.4)
            .setCanSleep(false),
        );
        const collider = this.world.createCollider(
          this.R.ColliderDesc.cuboid(inp.halfW, inp.halfH, inp.halfL)
            .setMassProperties(
              Math.max(600, inp.mass),
              { x: 0, y: 0, z: 0 },
              { x: inp.mass * 2.0, y: inp.mass * 2.4, z: inp.mass * 1.4 },
              { x: 0, y: 0, z: 0, w: 1 },
            )
            .setCollisionGroups(COLLISION_GROUP_CHASSIS)
            .setFriction(0.28)
            .setRestitution(0.32),
          body,
        );
        slot = {
          id: inp.id,
          body,
          collider,
          lastVx: inp.vx,
          lastVz: inp.vz,
          lastYawRate: inp.yawRate,
          lastX: inp.x,
          lastY: inp.y + inp.halfH + 0.18,
          lastZ: inp.z,
          halfW: inp.halfW,
          halfH: inp.halfH,
          halfL: inp.halfL,
          mass: inp.mass,
          touchedThisFrame: true,
        };
        this.rivals.set(inp.id, slot);
      } else {
        slot.touchedThisFrame = true;
        slot.lastX = inp.x;
        slot.lastY = inp.y + slot.halfH + 0.18;
        slot.lastZ = inp.z;
        slot.body.setTranslation({ x: inp.x, y: slot.lastY, z: inp.z }, true);
        slot.body.setRotation(
          { x: 0, y: Math.sin(inp.yaw * 0.5), z: 0, w: Math.cos(inp.yaw * 0.5) },
          true,
        );
      }
      slot.lastVx = inp.vx;
      slot.lastVz = inp.vz;
      slot.lastYawRate = inp.yawRate;
      slot.body.setLinvel({ x: inp.vx, y: 0, z: inp.vz }, true);
      slot.body.setAngvel({ x: 0, y: inp.yawRate, z: 0 }, true);
    }

    // Remove stale rival bodies no longer active
    for (const [id, r] of this.rivals) {
      if (!r.touchedThisFrame) {
        try {
          this.world.removeRigidBody(r.body);
        } catch {
          // ignore
        }
        this.rivals.delete(id);
      }
    }
  }

  public collectRivalImpulses(): RapierRivalImpulse[] {
    this.pendingImpulses.length = 0;
    for (const r of this.rivals.values()) {
      const lv = r.body.linvel();
      const av = r.body.angvel();
      const dvx = lv.x - r.lastVx;
      const dvz = lv.z - r.lastVz;
      const dYawRate = av.y - r.lastYawRate;
      const impactSpeed = Math.hypot(dvx, dvz);
      if (impactSpeed > 0.35 || Math.abs(dYawRate) > 0.15) {
        this.pendingImpulses.push({
          id: r.id,
          dvx: clamp(dvx, -26, 26),
          dvz: clamp(dvz, -26, 26),
          dYawRate: clamp(dYawRate, -6, 6),
          contactX: r.lastX,
          contactY: r.lastY,
          contactZ: r.lastZ,
          impactSpeed,
        });
      }
      // Keep rivals level in the proxy world (visual tilt handled by their own controller)
      r.body.setLinvel({ x: lv.x, y: 0, z: lv.z }, true);
    }
    return this.pendingImpulses;
  }

  public dispose(): void {
    this.rivals.clear();
    this.pendingImpulses.length = 0;
    try {
      this.world.free();
    } catch {
      // ignore teardown errors
    }
  }
}

let sharedRapierWorld: SharedRapierWorld | null = null;

function acquireSharedWorld(R: typeof RAPIER): SharedRapierWorld {
  if (!sharedRapierWorld || sharedRapierWorld.R !== R) {
    sharedRapierWorld = new SharedRapierWorld(R);
  }
  sharedRapierWorld.refCount += 1;
  return sharedRapierWorld;
}

function releaseSharedWorld(): void {
  if (!sharedRapierWorld) return;
  sharedRapierWorld.refCount = Math.max(0, sharedRapierWorld.refCount - 1);
  if (sharedRapierWorld.refCount === 0) {
    const w = sharedRapierWorld;
    sharedRapierWorld = null;
    w.dispose();
  }
}

/** Sync active rival vehicles into the shared Rapier 3D world before stepping. */
export function syncRapierRivals(rivals: readonly RapierRivalSyncInput[]): void {
  sharedRapierWorld?.syncRivals(rivals);
}

/** Retrieve rigid-body velocity impulses generated against rival cars during the last Rapier step. */
export function consumeRapierRivalImpulses(): RapierRivalImpulse[] {
  if (!sharedRapierWorld) return [];
  return sharedRapierWorld.collectRivalImpulses();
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
 * Fully independent Rapier 3D DynamicRayCastVehicleController physics engine
 * running inside a shared RAPIER.World so vehicles collide rigidly with each other,
 * perform standing burnouts & 360° donuts, and undergo real 3D rollovers/flips.
 */
export class RapierVehiclePhysics {
  private readonly R: typeof RAPIER;
  private readonly spec: VehicleSpec;
  private readonly drivetrain: 'rwd' | 'fwd' | 'awd';
  private readonly isNpc: boolean;

  private readonly shared: SharedRapierWorld;
  private readonly world: RAPIER.World;
  private readonly floorBody: RAPIER.RigidBody;
  private readonly floorColliderHandle: number;
  private readonly carBody: RAPIER.RigidBody;
  private readonly carColliderHandle: number;
  private readonly vehicle: RAPIER.DynamicRayCastVehicleController;
  private readonly filterPredicate: (col: RAPIER.Collider) => boolean;

  private readonly wheelRestLen: number;
  private readonly wheelEqLen: number;
  private readonly wheelAttachY: number;
  private readonly wheelRadiusAvg: number;
  private readonly baseFrontSteerRad: number;
  private readonly baseSuspStiffness: number;
  private readonly frontSplit: number;
  private readonly peakEngineForce: number;
  private readonly baseBrakeFront: number;
  private readonly baseBrakeRear: number;
  private readonly baseHandbrake: number;
  private readonly isOffroad: boolean;
  private readonly wheelRadii: [number, number, number, number];
  private readonly baseMaxTravel: number;
  private readonly baseMaxSuspForce: number;
  private readonly baseLinearDamping = 0.02;
  private readonly baseAngularDamping = 0.16;
  private readonly totalBaseBrake: number;
  private readonly baseArbStiffness: number;
  private readonly boxW: number;
  private readonly boxH: number;
  private readonly boxL: number;
  private currentRestLen: number;
  private currentEqLen: number;
  private lastMaxTravelScale = 1.0;
  private lastRestLengthScale = 1.0;
  private lastMaxSuspForceScale = 1.0;
  private lastLinearDampingScale = 1.0;
  private lastAngularDampingScale = 1.0;
  private lastSolverIterations = 4;
  private lastPgsIterations = 1;

  private lastSpeed = 0;
  private lastLatVel = 0;
  private lastLongAccel = 0;
  private steerState = 0;
  private gear = 1;
  private rpm = 840;
  private shiftCooldown = 0;
  private upsideDownTimer = 0;
  private rightingTimer = 0;
  private initializedPose = false;
  private disposed = false;

  private readonly wheelOmegaOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelTravelOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelContactOut: [boolean, boolean, boolean, boolean] = [true, true, true, true];
  private readonly bodyQuatOut: [number, number, number, number] = [0, 0, 0, 1];
  private readonly result: RapierStepResult = {
    speed: 0,
    latVel: 0,
    yawRate: 0,
    longAccel: 0,
    latAccel: 0,
    rpm: 840,
    gear: 1,
    pitchRad: 0,
    rollRad: 0,
    bodyQuat: this.bodyQuatOut,
    bodyOffsetY: 0,
    bodyHeightAboveGround: 0.78,
    bodyCenterLocalY: 0.78,
    isFlipped: false,
    isBurnoutOrDonut: false,
    isAirborne: false,
    deltaPosX: 0,
    deltaPosZ: 0,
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

  constructor(R: typeof RAPIER, spec: VehicleSpec, isNpc = false) {
    this.R = R;
    this.spec = spec;
    this.drivetrain = resolveDrivetrain(spec);
    this.isNpc = isNpc;
    this.isOffroad = spec.id === 'baja_buggy';
    const isSuv = spec.id === 'urus';

    this.shared = acquireSharedWorld(R);
    this.world = this.shared.world;

    // Oriented road slab inside shared world (collision group floor hits chassis & wheel rays only)
    this.floorBody = this.world.createRigidBody(
      R.RigidBodyDesc.fixed().setTranslation(0, -ROAD_SLAB_HALF_H, 0),
    );
    const floorCol = this.world.createCollider(
      R.ColliderDesc.cuboid(ROAD_SLAB_HALF_W, ROAD_SLAB_HALF_H, ROAD_SLAB_HALF_L)
        .setCollisionGroups(COLLISION_GROUP_FLOOR)
        .setFriction(0.65)
        .setRestitution(0.15),
      this.floorBody,
    );
    this.floorColliderHandle = floorCol.handle;

    // Full-height car hull matching visual cabin roof & bumpers so roof/side slides stay solidly above asphalt
    const boxW = clamp(spec.physBoxSize[0] * 0.5, 0.80, 1.28);
    const boxH = clamp(spec.physBoxSize[1] * 0.52, 0.58, 0.80);
    const boxL = clamp(spec.physBoxSize[2] * 0.48, 1.85, 2.75);
    this.boxW = boxW;
    this.boxH = boxH;
    this.boxL = boxL;
    this.wheelRadiusAvg = (spec.frontRadius + spec.rearRadius) * 0.5;
    this.wheelAttachY = -boxH * 0.48;
    this.wheelRestLen = this.isOffroad ? 0.42 : isSuv ? 0.30 : 0.26;
    this.baseSuspStiffness = this.isOffroad ? 34 : isSuv ? 46 : 52;
    const expectedSag = (9.81 * 0.25) / this.baseSuspStiffness;
    this.wheelEqLen = Math.max(0.12, this.wheelRestLen - expectedSag);
    this.currentRestLen = this.wheelRestLen;
    this.currentEqLen = this.wheelEqLen;
    this.baseFrontSteerRad = (clamp(spec.maxSteerDeg, 28, 42) * Math.PI) / 180;
    this.frontSplit = this.drivetrain === 'fwd' ? 0.65 : this.drivetrain === 'awd' ? 0.44 : 0.32;
    this.wheelRadii = [spec.frontRadius, spec.frontRadius, spec.rearRadius, spec.rearRadius];
    this.baseMaxSuspForce = spec.mass * 28;
    this.baseArbStiffness = spec.mass * 2.2;

    const rawAccel = Math.max(13.5, spec.gearTorque[0] ?? 14.5);
    const accelMult =
      this.isOffroad ? 0.44 :
      isSuv ? 0.56 :
      spec.id === 'i30' ? 0.55 :
      0.58;
    this.peakEngineForce = spec.mass * rawAccel * accelMult;
    this.baseBrakeFront = spec.mass * 12.2;
    this.baseBrakeRear = spec.mass * 4.4;
    this.totalBaseBrake = this.baseBrakeFront + this.baseBrakeRear;
    this.baseHandbrake = spec.mass * 13.8;

    // Realistic slightly elevated CoM & roll inertia so hard curbs / high-speed flicks / rival T-bones can tip & flip the car
    const comY = this.isOffroad ? 0.02 : isSuv ? -0.02 : -0.09;
    const startY = this.wheelRadiusAvg + this.currentEqLen - this.wheelAttachY;
    this.carBody = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(0, startY, 0)
        .setLinearDamping(this.baseLinearDamping)
        .setAngularDamping(this.baseAngularDamping)
        .setCanSleep(false),
    );
    const carCol = this.world.createCollider(
      R.ColliderDesc.cuboid(boxW, boxH, boxL)
        .setMassProperties(
          spec.mass,
          { x: 0, y: comY, z: 0 },
          { x: spec.mass * 1.45, y: spec.yawInertia, z: spec.mass * 0.68 },
          { x: 0, y: 0, z: 0, w: 1 },
        )
        .setCollisionGroups(COLLISION_GROUP_CHASSIS)
        .setFriction(0.42)
        .setRestitution(0.24),
      this.carBody,
    );
    this.carColliderHandle = carCol.handle;
    // Wheel raycasts ONLY hit the oriented ground slab (never climb onto rival roofs)
    this.filterPredicate = (col: RAPIER.Collider) => col.handle === this.floorColliderHandle;

    this.vehicle = this.world.createVehicleController(this.carBody);
    this.vehicle.setIndexForwardAxis = 2;
    this.vehicle.indexUpAxis = 1;

    const wheelDefs = [
      { x: spec.frontHalfTrack, z: spec.frontTireZ, r: spec.frontRadius, isFront: true },
      { x: -spec.frontHalfTrack, z: spec.frontTireZ, r: spec.frontRadius, isFront: true },
      { x: spec.rearHalfTrack, z: spec.rearTireZ, r: spec.rearRadius, isFront: false },
      { x: -spec.rearHalfTrack, z: spec.rearTireZ, r: spec.rearRadius, isFront: false },
    ];
    const compDamp = 2 * Math.sqrt(this.baseSuspStiffness) * 0.55;
    const relaxDamp = 2 * Math.sqrt(this.baseSuspStiffness) * 0.65;
    const maxTravel = this.isOffroad ? 0.34 : 0.24;
    this.baseMaxTravel = maxTravel;

    for (let i = 0; i < 4; i++) {
      const wd = wheelDefs[i];
      this.vehicle.addWheel(
        { x: wd.x, y: this.wheelAttachY, z: wd.z },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        this.wheelRestLen,
        wd.r,
      );
      this.vehicle.setWheelSuspensionStiffness(i, this.baseSuspStiffness);
      this.vehicle.setWheelSuspensionCompression(i, compDamp);
      this.vehicle.setWheelSuspensionRelaxation(i, relaxDamp);
      this.vehicle.setWheelMaxSuspensionTravel(i, maxTravel);
      this.vehicle.setWheelMaxSuspensionForce(i, this.baseMaxSuspForce);
      this.vehicle.setWheelFrictionSlip(i, this.isOffroad ? 1.85 : 2.05);
      this.vehicle.setWheelSideFrictionStiffness(i, wd.isFront ? 0.98 : 1.15);
    }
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
    const targetBodyY = avgGroundY + this.wheelRadiusAvg + this.currentEqLen - this.wheelAttachY;

    this.floorBody.setTranslation({ x: posX, y: avgGroundY - ROAD_SLAB_HALF_H, z: posZ }, false);
    this.floorBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, false);
    this.carBody.setTranslation({ x: posX, y: targetBodyY, z: posZ }, true);
    this.carBody.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }, true);
    this.carBody.setLinvel({ x: sinY * speed + cosY * latVel, y: 0, z: cosY * speed - sinY * latVel }, true);
    this.carBody.setAngvel({ x: 0, y: yawRate, z: 0 }, true);

    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.lastLongAccel = 0;
    this.upsideDownTimer = 0;
    this.rightingTimer = 0;
    this.initializedPose = true;
  }

  /** Called when an external wall graze / prop impact occurs — keeps existing roll/pitch tumbling alive. */
  public syncExternalVelocities(speed: number, latVel: number, yawRate: number, yaw: number): void {
    if (this.disposed || !this.initializedPose) return;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const lv = this.carBody.linvel();
    const av = this.carBody.angvel();
    this.carBody.setLinvel(
      {
        x: sinY * speed + cosY * latVel,
        y: clamp(lv.y, -12, 12),
        z: cosY * speed - sinY * latVel,
      },
      true,
    );
    this.carBody.setAngvel(
      { x: clamp(av.x, -8, 8), y: yawRate, z: clamp(av.z, -8, 8) },
      true,
    );
    this.lastSpeed = speed;
    this.lastLatVel = latVel;
  }

  public reset(posX = 0, avgGroundY = 0, posZ = 0, yaw = 0): void {
    if (this.disposed) return;
    this.syncPoseAndVelocity(posX, avgGroundY, posZ, yaw, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      this.vehicle.setWheelEngineForce(i, 0);
      this.vehicle.setWheelBrake(i, 0);
      this.vehicle.setWheelSteering(i, 0);
    }
    this.steerState = 0;
    this.gear = 1;
    this.rpm = 840;
    this.shiftCooldown = 0;
    this.upsideDownTimer = 0;
    this.rightingTimer = 0;
    this.wheelOmegaOut.fill(0);
    this.wheelTravelOut.fill(0);
    this.wheelContactOut.fill(true);
    this.bodyQuatOut[0] = 0;
    this.bodyQuatOut[1] = Math.sin(yaw * 0.5);
    this.bodyQuatOut[2] = 0;
    this.bodyQuatOut[3] = Math.cos(yaw * 0.5);
  }

  public step(params: RapierStepParams): RapierStepResult {
    const dt = Math.max(1 / 240, Math.min(0.05, params.dt));
    const sinY = Math.sin(params.yaw);
    const cosY = Math.cos(params.yaw);
    const tune = params.tuning;

    if (!this.initializedPose) {
      this.syncPoseAndVelocity(params.posX, params.avgGroundY, params.posZ, params.yaw, 0, 0, 0);
    }
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);

    // 1. Update oriented ground slab from 4-corner road heights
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
    const slabQuat = quatFromBasis(lx, ly, lz, nx, ny, nz, fx, fy, fz);

    this.floorBody.setTranslation(
      {
        x: params.posX - nx * ROAD_SLAB_HALF_H,
        y: params.avgGroundY - ny * ROAD_SLAB_HALF_H,
        z: params.posZ - nz * ROAD_SLAB_HALF_H,
      },
      false,
    );
    this.floorBody.setRotation(slabQuat, false);

    // Inspect current chassis orientation (true 3D up vector + exact rotated-box support height)
    const curRotPre = this.carBody.rotation();
    const prx = curRotPre.x;
    const pry = curRotPre.y;
    const prz = curRotPre.z;
    const prw = curRotPre.w;
    const r10Pre = 2 * (prx * pry + prw * prz);
    const curUpY = 1 - 2 * (prx * prx + prz * prz);
    const r12Pre = 2 * (pry * prz - prw * prx);
    const wasFlipped = curUpY < 0.35;
    const supportYPre =
      Math.abs(r10Pre) * this.boxW + Math.abs(curUpY) * this.boxH + Math.abs(r12Pre) * this.boxL;

    // 2. Resync only on huge teleport/underground clip so real Rapier collisions & rollovers play out untouched
    const curPosPre = this.carBody.translation();
    const xzDrift = Math.hypot(params.posX - curPosPre.x, params.posZ - curPosPre.z);
    const minBodyYPre = params.avgGroundY + (Math.abs(curUpY) < 0.90 ? supportYPre : Math.min(supportYPre, this.wheelRadiusAvg * 0.85));
    if (xzDrift > 4.0) {
      // Genuine teleport/reset
      this.carBody.setTranslation(
        { x: params.posX, y: Math.max(curPosPre.y, minBodyYPre + 0.15), z: params.posZ },
        true,
      );
    } else if (curPosPre.y < minBodyYPre) {
      const lvPre = this.carBody.linvel();
      this.carBody.setTranslation({ x: curPosPre.x, y: minBodyYPre, z: curPosPre.z }, true);
      if (lvPre.y < 0) {
        this.carBody.setLinvel({ x: lvPre.x * 0.96, y: -lvPre.y * 0.16, z: lvPre.z * 0.96 }, true);
      }
    }

    // Read ONLY Rapier's own native solver parameters (strict engine isolation)
    const native = params.nativeParams;
    const compScale = native ? clamp(native.compressionDampingScale, 0.5, 1.8) : 1.0;
    const relaxScale = native ? clamp(native.relaxationDampingScale, 0.5, 1.8) : 1.0;
    const slipScale = native ? clamp(native.frictionSlipScale, 0.6, 1.5) : 1.0;
    const sideFricScale = native ? clamp(native.sideFrictionScale, 0.6, 1.5) : 1.0;
    const travelScale = native ? clamp(native.maxTravelScale, 0.6, 1.6) : 1.0;
    const restLenScale = native ? clamp(native.rapierRestLengthScale, 0.65, 1.5) : 1.0;
    const maxSuspForceScale = native ? clamp(native.rapierMaxSuspForceScale, 0.5, 2.0) : 1.0;
    const frontGripScale = native ? clamp(native.rapierFrontGripScale, 0.7, 1.3) : 1.0;
    const rearGripScale = native ? clamp(native.rapierRearGripScale, 0.7, 1.3) : 1.0;
    const frontSideScale = native ? clamp(native.rapierFrontSideStiffScale, 0.6, 1.5) : 1.0;
    const rearSideScale = native ? clamp(native.rapierRearSideStiffScale, 0.6, 1.5) : 1.0;
    const arbFrontScale = native ? clamp(native.rapierAntiRollFrontScale, 0.0, 2.0) : 1.0;
    const arbRearScale = native ? clamp(native.rapierAntiRollRearScale, 0.0, 2.0) : 1.0;
    const driveBiasOffset = native ? clamp(native.rapierDriveBiasOffset, -0.35, 0.35) : 0.0;
    const brakeBiasFront = native ? clamp(native.rapierBrakeBiasFront, 0.35, 0.9) : 0.74;
    const aeroDragScale = native ? clamp(native.rapierAeroDragScale, 0.5, 1.8) : 1.0;
    const downforceScale = native ? clamp(native.rapierDownforceScale, 0.4, 2.0) : 1.0;
    const linDampScale = native ? clamp(native.rapierLinearDampingScale, 0.0, 4.0) : 1.0;
    const angDampScale = native ? clamp(native.rapierAngularDampingScale, 0.2, 2.5) : 1.0;
    const solverIters = native ? Math.round(clamp(native.rapierSolverIterations, 2, 16)) : 4;
    const pgsIters = native ? Math.round(clamp(native.rapierPgsIterations, 1, 8)) : 1;

    // Live general handling scales (all 18 keys active on Rapier)
    const counterSteerAssist = clamp(tune.counterSteerAssist, 0.0, 2.0);
    const maxDriftAngleScale = clamp(tune.maxDriftAngleScale, 0.5, 2.0);
    const topSpeedScale = clamp(tune.topSpeedScale, 0.7, 1.4);
    const launchSpinScale = clamp(tune.launchWheelspinScale, 0.2, 2.0);
    const trailBrakeTurnIn = clamp(tune.trailBrakeTurnIn, 0.2, 2.0);
    const weightTransferScale = clamp(tune.weightTransferScale, 0.3, 2.0);

    // Apply cached RigidBody / IntegrationParameters updates only on change
    if (Math.abs(linDampScale - this.lastLinearDampingScale) > 0.005) {
      this.lastLinearDampingScale = linDampScale;
      this.carBody.setLinearDamping(this.baseLinearDamping * linDampScale);
    }
    if (Math.abs(angDampScale - this.lastAngularDampingScale) > 0.005) {
      this.lastAngularDampingScale = angDampScale;
      this.carBody.setAngularDamping(this.baseAngularDamping * angDampScale);
    }
    if (solverIters !== this.lastSolverIterations) {
      this.lastSolverIterations = solverIters;
      this.world.integrationParameters.numSolverIterations = solverIters;
    }
    if (pgsIters !== this.lastPgsIterations) {
      this.lastPgsIterations = pgsIters;
      this.world.integrationParameters.numInternalPgsIterations = pgsIters;
    }

    const travelChanged = Math.abs(travelScale - this.lastMaxTravelScale) > 0.005;
    if (travelChanged) this.lastMaxTravelScale = travelScale;
    const restLenChanged = Math.abs(restLenScale - this.lastRestLengthScale) > 0.005;
    if (restLenChanged) {
      this.lastRestLengthScale = restLenScale;
      this.currentRestLen = this.wheelRestLen * restLenScale;
      const expectedSag = (9.81 * 0.25) / this.baseSuspStiffness;
      this.currentEqLen = Math.max(0.08, this.currentRestLen - expectedSag);
    }
    const maxForceChanged = Math.abs(maxSuspForceScale - this.lastMaxSuspForceScale) > 0.005;
    if (maxForceChanged) this.lastMaxSuspForceScale = maxSuspForceScale;

    // 3. Independent steering smoothing & speed-sensitive lock cap
    const isDrift = params.driveMode === 'drift' && !this.isNpc;
    const isSport = params.driveMode === 'sport';
    const rawSteer = clamp(params.steerInput, -1, 1);

    const curRot = curRotPre;
    const curFx = 2 * (curRot.x * curRot.z + curRot.w * curRot.y);
    const curFy = 2 * (curRot.y * curRot.z - curRot.w * curRot.x);
    const curFz = 1 - 2 * (curRot.x * curRot.x + curRot.y * curRot.y);
    const curYawLen = Math.hypot(curFx, curFz) || 1;
    const bodySinY = curFx / curYawLen;
    const bodyCosY = curFz / curYawLen;

    const curLv = this.carBody.linvel();
    const curAv = this.carBody.angvel();
    const curFwdSpd = curLv.x * bodySinY + curLv.z * bodyCosY;
    const curLatVel = curLv.x * bodyCosY - curLv.z * bodySinY;
    const absSpd = Math.abs(curFwdSpd);
    const vSq = absSpd * absSpd;

    // Detect standing burnout (brake + throttle at low speed) & donuts (full lock + throttle at low speed)
    const isStandingBurnout =
      !this.isNpc &&
      !wasFlipped &&
      params.throttle > 0.22 &&
      (params.brake > 0.14 || params.handbrake) &&
      absSpd < 5.5;
    const isDonutIntent =
      !this.isNpc &&
      !wasFlipped &&
      params.throttle > 0.25 &&
      Math.abs(rawSteer) > 0.35 &&
      absSpd < 15.5 &&
      (this.drivetrain !== 'fwd' || params.handbrake);
    const isBurnoutOrDonut = isStandingBurnout || isDonutIntent;

    const isCounterSteering = absSpd > 3.5 && Math.abs(curLatVel) > 1.2 && rawSteer * curLatVel > 0.05;
    const csRateBoost = isCounterSteering ? 1.0 + 0.35 * (counterSteerAssist - 1.0) : 1.0;
    const linW = clamp(tune.steerLinearity, 0.15, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linW * Math.abs(rawSteer) + (1 - linW) * rawSteer * rawSteer);
    const steerRate =
      (Math.abs(rawSteer) < 0.05 ? 16.0 : 12.8) *
      clamp(tune.steerSpeedScale, 0.6, 1.6) *
      clamp(csRateBoost, 0.6, 1.7);
    this.steerState = damp(this.steerState, shapedSteer, steerRate, dt);

    const targetLat =
      (isDrift ? 15.5 : isSport ? 14.5 : 13.0) * clamp(tune.highSpeedSteerAuthority, 0.65, 1.35);
    const speedExtraFade = clamp(1.0 - absSpd / 45.0, 0.18, 1.0);
    const lockCap =
      absSpd > 5.0 && curFwdSpd >= -0.5 && !isDonutIntent
        ? Math.min(
            this.baseFrontSteerRad,
            Math.atan2(this.spec.wheelbase * targetLat, Math.max(1.0, vSq)) +
              (isDrift ? 0.04 : isSport ? 0.018 : 0.014) * speedExtraFade +
              (params.handbrake ? 0.09 * speedExtraFade : 0.0),
          )
        : this.baseFrontSteerRad;
    const csAngleBoost = isCounterSteering
      ? clamp(1.0 + 0.12 * (counterSteerAssist - 1.0), 0.85, 1.22)
      : 1.0;
    const steerAngle = clamp(
      this.steerState * lockCap * tune.steerAngleScale * csAngleBoost,
      -this.baseFrontSteerRad,
      this.baseFrontSteerRad,
    );
    this.vehicle.setWheelSteering(0, steerAngle);
    this.vehicle.setWheelSteering(1, steerAngle);

    // 4. Independent suspension & tire friction update per wheel
    const suspStiff = this.baseSuspStiffness * clamp(tune.suspensionStiffnessScale, 0.65, 1.45);
    const compDamp = 2 * Math.sqrt(suspStiff) * 0.55 * compScale;
    const relaxDamp = 2 * Math.sqrt(suspStiff) * 0.65 * relaxScale;
    const modeGrip = isDrift ? 0.96 : isSport ? 1.08 : 1.0;
    const baseSlip =
      (this.isOffroad ? 1.85 : 2.05) *
      clamp(0.92 + (tune.lateralGripScale - 1.0) * 0.35, 0.78, 1.25) *
      modeGrip *
      slipScale;

    const longShift = clamp((-this.lastLongAccel / 18.0) * 0.12 * weightTransferScale, -0.16, 0.16);
    const trailBrakeActive = params.brake > 0.1 && Math.abs(this.steerState) > 0.08 && absSpd > 4.0;
    const trailBrakeFrontBoost = trailBrakeActive
      ? clamp(1.0 + 0.14 * (trailBrakeTurnIn - 1.0) * params.brake, 0.86, 1.24)
      : 1.0;
    const trailBrakeRearLoosen = trailBrakeActive
      ? clamp(1.0 - 0.12 * (trailBrakeTurnIn - 1.0) * params.brake, 0.76, 1.12)
      : 1.0;

    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const off = clamp(params.wheels[i].offRoadBlend, 0, 1);
      const offMult = 1.0 - off * (1.0 - clamp(this.spec.offRoadRetention * tune.offRoadGripScale, 0.52, 0.98));
      const rearDriftMult =
        isDrift && !isFront ? clamp(0.74 / Math.max(0.65, tune.driftSlideScale), 0.58, 0.86) : 1.0;

      // Burnouts & donuts dramatically loosen the rear axle so the car spins freely & paints rubber
      let burnoutRearMult = 1.0;
      let donutRearSideMult = 1.0;
      if (!isFront && isStandingBurnout && this.drivetrain !== 'fwd') {
        burnoutRearMult = 0.24;
        donutRearSideMult = 0.26;
      } else if (!isFront && isDonutIntent) {
        burnoutRearMult = 0.42;
        donutRearSideMult = 0.30;
      } else if (isFront && isStandingBurnout && this.drivetrain === 'fwd') {
        burnoutRearMult = 0.28;
        donutRearSideMult = 0.35;
      }

      const axleGrip = isFront
        ? frontGripScale * (1.0 + longShift) * trailBrakeFrontBoost
        : rearGripScale * (1.0 - longShift) * trailBrakeRearLoosen;
      const sideStiff =
        (isFront
          ? (isDrift ? 1.0 : 0.98) * frontSideScale * trailBrakeFrontBoost * (isDonutIntent ? 1.18 : 1.0)
          : (isDrift ? 0.76 : 1.12) * rearSideScale * trailBrakeRearLoosen * donutRearSideMult) *
        sideFricScale;

      this.vehicle.setWheelSuspensionStiffness(i, suspStiff);
      this.vehicle.setWheelSuspensionCompression(i, compDamp);
      this.vehicle.setWheelSuspensionRelaxation(i, relaxDamp);
      this.vehicle.setWheelFrictionSlip(i, baseSlip * offMult * rearDriftMult * axleGrip * burnoutRearMult);
      this.vehicle.setWheelSideFrictionStiffness(i, sideStiff);
      if (travelChanged) {
        this.vehicle.setWheelMaxSuspensionTravel(i, this.baseMaxTravel * travelScale);
      }
      if (restLenChanged) {
        this.vehicle.setWheelSuspensionRestLength(i, this.currentRestLen);
      }
      if (maxForceChanged) {
        this.vehicle.setWheelMaxSuspensionForce(i, this.baseMaxSuspForce * maxSuspForceScale);
      }
    }

    // 5. Independent Gearbox, Engine Force, Brake & Reverse (unlocked standing burnouts & donuts)
    const numGears = this.spec.gearRatios.length;
    const gearMaxSpeeds = this.spec.gearMaxSpeeds;
    const topSpeedLimit = params.speedLimitMps;
    let engineForce = 0;
    let brakeFront = 0;
    let brakeRear = 0;
    const targetBrakeFront = this.totalBaseBrake * brakeBiasFront;
    const targetBrakeRear = this.totalBaseBrake * (1.0 - brakeBiasFront);

    const launchFactor =
      absSpd < 12.0 && params.throttle > 0.25
        ? clamp(1.0 + (launchSpinScale - 1.0) * 0.26 * (1.0 - absSpd / 12.0), 0.78, 1.38)
        : 1.0;

    const isAuto = params.transmissionMode === 'auto';
    if (isStandingBurnout) {
      if (this.gear < 1) this.gear = 1;
      // Hold front brakes during brake-stand so the rear spins violently in place!
      brakeFront = this.drivetrain === 'fwd' ? 0 : targetBrakeFront * 1.15 * Math.max(0.55, params.brake);
      brakeRear = this.drivetrain === 'fwd' ? this.baseHandbrake * 1.1 : 0;
      engineForce = this.peakEngineForce * clamp(tune.engineTorqueScale, 0.6, 1.5) * 1.05 * params.throttle;
    } else if (isAuto) {
      if (params.brake > 0.04 && params.throttle < 0.04 && curFwdSpd <= 0.6) {
        this.gear = -1;
        const revRatio = clamp(-curFwdSpd / Math.max(1, params.maxReverseSpeedMps), 0, 1);
        engineForce = -this.peakEngineForce * 0.65 * (1.0 - 0.72 * revRatio) * params.brake;
      } else if (params.throttle > 0.04 && curFwdSpd < -0.6) {
        brakeFront = targetBrakeFront * tune.brakeForceScale * params.throttle;
        brakeRear = targetBrakeRear * tune.brakeForceScale * params.throttle;
      } else if (params.brake > 0.04 && curFwdSpd > 0.6 && !params.handbrake) {
        brakeFront = targetBrakeFront * tune.brakeForceScale * params.brake;
        brakeRear = targetBrakeRear * tune.brakeForceScale * params.brake;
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
        if (this.shiftCooldown <= 0 && !isDonutIntent) {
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
        const spdRatio = clamp(Math.max(0, curFwdSpd) / Math.max(1, topSpeedLimit), 0, 1.05);
        const gearScale = 1.0 - ((this.gear - 1) / Math.max(1, numGears)) * 0.34;
        const limiter = spdRatio > 0.94 ? clamp((1.0 - spdRatio) / 0.06, 0, 1) : 1.0;
        engineForce =
          this.peakEngineForce *
          clamp(tune.engineTorqueScale, 0.6, 1.5) *
          launchFactor *
          (isSport ? 1.1 : 1.0) *
          gearScale *
          limiter *
          params.throttle;
      }
    } else {
      this.gear = clamp(params.requestedGear, -1, numGears);
      if (params.brake > 0.04 && !params.handbrake) {
        brakeFront = targetBrakeFront * tune.brakeForceScale * params.brake;
        brakeRear = targetBrakeRear * tune.brakeForceScale * params.brake;
      } else if (this.gear === -1) {
        const revRatio = clamp(-curFwdSpd / Math.max(1, params.maxReverseSpeedMps), 0, 1);
        engineForce = -this.peakEngineForce * 0.65 * (1.0 - 0.72 * revRatio) * params.throttle;
      } else if (this.gear >= 1) {
        const gMax = (gearMaxSpeeds[this.gear - 1] ?? topSpeedLimit) * topSpeedScale;
        const gRatio = clamp(Math.max(0, curFwdSpd) / Math.max(1, gMax), 0, 1.05);
        const limiter = gRatio > 0.94 ? clamp((1.0 - gRatio) / 0.06, 0, 1) : 1.0;
        const gearScale = 1.0 - ((this.gear - 1) / Math.max(1, numGears)) * 0.34;
        engineForce =
          this.peakEngineForce *
          clamp(tune.engineTorqueScale, 0.6, 1.5) *
          launchFactor *
          gearScale *
          limiter *
          params.throttle;
      }
    }

    if (params.handbrake && !isStandingBurnout) {
      brakeRear = Math.max(brakeRear, this.baseHandbrake * tune.handbrakePowerScale);
    }

    // No engine thrust while upside down
    if (wasFlipped) {
      engineForce = 0;
    }

    const effectiveFrontSplit = isStandingBurnout && this.drivetrain !== 'fwd'
      ? 0.0
      : clamp(this.frontSplit + driveBiasOffset, 0.0, 1.0);
    this.vehicle.setWheelEngineForce(0, engineForce * effectiveFrontSplit * 0.5);
    this.vehicle.setWheelEngineForce(1, engineForce * effectiveFrontSplit * 0.5);
    this.vehicle.setWheelEngineForce(2, engineForce * (1 - effectiveFrontSplit) * 0.5);
    this.vehicle.setWheelEngineForce(3, engineForce * (1 - effectiveFrontSplit) * 0.5);

    const steps = dt > 0.022 ? 2 : 1;
    const subDt = dt / steps;

    const absSlipDegNow = Math.abs((Math.atan2(curLatVel, Math.max(2.0, absSpd)) * 180) / Math.PI);
    const cbcBase =
      !params.handbrake && absSpd > 6.0 && absSlipDegNow > 2.5
        ? clamp(1.0 - (absSlipDegNow - 2.5) / 14.0, 0.35, 1.0)
        : 1.0;
    const cbcScale = trailBrakeActive
      ? clamp(cbcBase * (1.0 - 0.14 * (trailBrakeTurnIn - 1.0)), 0.25, 1.0)
      : cbcBase;

    const brakeFrontImp = brakeFront * subDt;
    const brakeRearImp = (params.handbrake ? brakeRear : brakeRear * cbcScale) * subDt;
    this.vehicle.setWheelBrake(0, brakeFrontImp * 0.5);
    this.vehicle.setWheelBrake(1, brakeFrontImp * 0.5);
    this.vehicle.setWheelBrake(2, brakeRearImp * 0.5);
    this.vehicle.setWheelBrake(3, brakeRearImp * 0.5);

    // 6. Aero drag, downforce, physical ARBs, donut power-oversteer, curb rollover trip & ESC
    this.carBody.resetForces(false);
    this.carBody.resetTorques(false);
    if (vSq > 1.0 && !wasFlipped) {
      const dragScale = (1.0 - clamp(params.draftFactor, 0, 0.6) * 0.35) * aeroDragScale;
      const aeroDrag = 0.36 * vSq * dragScale;
      const downforce = (this.isOffroad ? 0.75 : 1.45) * vSq * downforceScale;
      const dirSign = curFwdSpd >= 0 ? -1 : 1;
      this.carBody.addForce(
        { x: bodySinY * aeroDrag * dirSign, y: -downforce, z: bodyCosY * aeroDrag * dirSign },
        true,
      );
    }

    let torqX = 0;
    let torqY = 0;
    let torqZ = 0;

    // Physical anti-roll bars (weaker in drift/offroad so body genuinely leans and can tip onto two wheels!)
    if ((arbFrontScale > 0.01 || arbRearScale > 0.01) && !wasFlipped) {
      const c0 = this.vehicle.wheelIsInContact(0);
      const c1 = this.vehicle.wheelIsInContact(1);
      const c2 = this.vehicle.wheelIsInContact(2);
      const c3 = this.vehicle.wheelIsInContact(3);
      const len0 = c0 ? (this.vehicle.wheelSuspensionLength(0) ?? this.currentEqLen) : this.currentRestLen;
      const len1 = c1 ? (this.vehicle.wheelSuspensionLength(1) ?? this.currentEqLen) : this.currentRestLen;
      const len2 = c2 ? (this.vehicle.wheelSuspensionLength(2) ?? this.currentEqLen) : this.currentRestLen;
      const len3 = c3 ? (this.vehicle.wheelSuspensionLength(3) ?? this.currentEqLen) : this.currentRestLen;
      const frontArbTorque =
        arbFrontScale > 0.01
          ? clamp((len1 - len0) * this.baseArbStiffness * arbFrontScale * this.spec.frontHalfTrack, -this.spec.mass * 2.1, this.spec.mass * 2.1)
          : 0;
      const rearArbTorque =
        arbRearScale > 0.01
          ? clamp((len3 - len2) * this.baseArbStiffness * arbRearScale * this.spec.rearHalfTrack, -this.spec.mass * 2.1, this.spec.mass * 2.1)
          : 0;
      const totalArbRoll = frontArbTorque + rearArbTorque;
      if (Math.abs(totalArbRoll) > 1.0) {
        torqX += bodySinY * totalArbRoll;
        torqY += curFy * totalArbRoll;
        torqZ += bodyCosY * totalArbRoll;
      }
    }

    // Power-oversteer donut torque lets RWD/AWD whip crisp 360° donuts right in place!
    if (isDonutIntent && Math.abs(rawSteer) > 0.25) {
      const donutDir = Math.sign(rawSteer);
      const rearTorqueBias = this.drivetrain === 'rwd' ? 1.15 : this.drivetrain === 'awd' ? 0.92 : 0.72;
      const targetDonutYaw = donutDir * (2.6 + 1.4 * params.throttle);
      const yawDeficit = targetDonutYaw - curAv.y;
      torqY += yawDeficit * this.spec.mass * 2.8 * rearTorqueBias * params.throttle * Math.abs(rawSteer);
    }
    // Slight tail-kick during standing brake-stand burnout when steering
    if (isStandingBurnout && Math.abs(rawSteer) > 0.25) {
      torqY += Math.sign(rawSteer) * this.spec.mass * 2.1 * params.throttle * Math.abs(rawSteer);
    }

    // Curb/lateral rollover trip impulse: aggressive high-speed sideways slides or riding tall curbs can genuinely tip & flip the car!
    if (!wasFlipped) {
      const maxCurb = Math.max(w0.curbFactor, w1.curbFactor, w2.curbFactor, w3.curbFactor);
      const sideTripping = Math.abs(curLatVel) > 6.5 || (maxCurb > 0.35 && absSpd > 14.0 && Math.abs(this.steerState) > 0.45);
      if (sideTripping) {
        const stabilityResist = clamp(tune.stabilityControl, 0.15, 1.5);
        const curbTrip = maxCurb > 0.35 ? maxCurb * 1.45 : 0.45;
        const latFactor = clamp((Math.abs(curLatVel) - 4.5) / 10.0, 0, 1.4);
        const tripRoll =
          -Math.sign(curLatVel || this.steerState) *
          this.spec.mass *
          (latFactor * 4.8 + curbTrip * (absSpd / 28.0) * 5.2) /
          Math.max(0.55, stabilityResist);
        torqX += bodySinY * tripRoll;
        torqY += curFy * tripRoll;
        torqZ += bodyCosY * tripRoll;
      }
    }

    // ESC yaw stabilization (OFF during donuts, burnouts, handbrake & rollover!)
    if (!params.handbrake && !isBurnoutOrDonut && !wasFlipped && absSpd > 7.5) {
      const brakingBoost = params.brake > 0.25 ? 1.25 : 1.0;
      const escGain =
        (isDrift ? 0.55 : isSport ? 0.88 : 0.96) *
        brakingBoost *
        clamp(tune.stabilityControl, 0.15, 1.5);
      const desiredYaw = clamp((curFwdSpd * Math.tan(steerAngle)) / this.spec.wheelbase, -1.65, 1.65);
      const excessYaw = curAv.y - desiredYaw;
      if (Math.abs(excessYaw) > 0.12) {
        torqY -= excessYaw * this.spec.mass * 5.2 * escGain;
      }
      const slipRad = Math.atan2(curLatVel, Math.max(2.0, absSpd));
      const slipDeg = Math.abs((slipRad * 180) / Math.PI);
      const slipStartDeg = (isDrift ? 15.0 : 5.5) * maxDriftAngleScale;
      if (slipDeg > slipStartDeg) {
        const csBonus = isCounterSteering ? clamp(1.0 + 0.35 * (counterSteerAssist - 1.0), 0.7, 1.45) : 1.0;
        torqY +=
          Math.sign(slipRad) *
          clamp((slipDeg - slipStartDeg) / 10.0, 0, 1.6) *
          this.spec.mass *
          (isDrift ? 7.2 : 8.8) *
          escGain *
          csBonus;
      }
    }

    // Automatic self-righting recovery after resting upside down > 3.2s so player is never stuck
    if (wasFlipped) {
      this.upsideDownTimer += dt;
      if (this.upsideDownTimer > 3.2 && Math.hypot(curLv.x, curLv.z) < 4.5) {
        this.rightingTimer = 0.6;
        this.upsideDownTimer = 0;
      }
    } else {
      this.upsideDownTimer = 0;
    }
    if (this.rightingTimer > 0) {
      this.rightingTimer = Math.max(0, this.rightingTimer - dt);
      const popVy = Math.max(curLv.y, 3.2);
      this.carBody.setLinvel({ x: curLv.x * 0.7, y: popVy, z: curLv.z * 0.7 }, true);
      // Roll back upright around the car's forward axis
      const rightKick = this.spec.mass * 16.0;
      torqX += bodySinY * rightKick;
      torqZ += bodyCosY * rightKick;
    }

    if (Math.abs(torqX) > 1.0 || Math.abs(torqY) > 1.0 || Math.abs(torqZ) > 1.0) {
      this.carBody.addTorque({ x: torqX, y: torqY, z: torqZ }, true);
    }

    // 7. Step shared Rapier 3D world (chassis + rival collisions + raycast suspension)
    this.world.integrationParameters.dt = subDt;
    for (let s = 0; s < steps; s++) {
      this.vehicle.updateVehicle(subDt, undefined, undefined, this.filterPredicate);
      this.world.step();
    }

    // 8. Read back full 3D Rapier state & enforce exact oriented-box ground contact after step
    let postLv = this.carBody.linvel();
    let postAv = this.carBody.angvel();
    const postRot = this.carBody.rotation();
    let postPos = this.carBody.translation();

    const qx = postRot.x;
    const qy = postRot.y;
    const qz = postRot.z;
    const qw = postRot.w;
    this.bodyQuatOut[0] = qx;
    this.bodyQuatOut[1] = qy;
    this.bodyQuatOut[2] = qz;
    this.bodyQuatOut[3] = qw;

    const bfX = 2 * (qx * qz + qw * qy);
    const bfY = 2 * (qy * qz - qw * qx);
    const bfZ = 1 - 2 * (qx * qx + qy * qy);
    const blY = 2 * (qx * qy + qw * qz);
    const buY = 1 - 2 * (qx * qx + qz * qz);

    // Exact world-Y half-extent of the rotated car cuboid so roof/sides/bumpers never penetrate asphalt
    const supportYPost =
      Math.abs(blY) * this.boxW + Math.abs(buY) * this.boxH + Math.abs(bfY) * this.boxL;
    const isTiltedNow = buY < 0.90;
    const minPostY = params.avgGroundY + (isTiltedNow ? supportYPost : Math.min(supportYPost, this.wheelRadiusAvg * 0.85));
    if (postPos.y < minPostY) {
      this.carBody.setTranslation({ x: postPos.x, y: minPostY, z: postPos.z }, true);
      const scraping = buY < 0.55;
      const dampXZ = scraping ? Math.exp(-dt * 2.4) : 1.0;
      const nextVy = postLv.y < -0.5 ? -postLv.y * 0.16 : 0;
      this.carBody.setLinvel({ x: postLv.x * dampXZ, y: nextVy, z: postLv.z * dampXZ }, true);
      if (scraping) {
        const angDamp = Math.exp(-dt * 2.2);
        this.carBody.setAngvel({ x: postAv.x * angDamp, y: postAv.y * angDamp, z: postAv.z * angDamp }, true);
      }
      postPos = this.carBody.translation();
      postLv = this.carBody.linvel();
      postAv = this.carBody.angvel();
    }

    const rapYaw = Math.atan2(bfX, bfZ);
    const sinRY = Math.sin(rapYaw);
    const cosRY = Math.cos(rapYaw);
    const rawSpeed = postLv.x * sinRY + postLv.z * cosRY;
    const rawLatVel = postLv.x * cosRY - postLv.z * sinRY;
    const speed = clamp(rawSpeed, -params.maxReverseSpeedMps, params.speedLimitMps);
    const latVel = clamp(rawLatVel, -42, 42);
    const yawRate = clamp(postAv.y, -7.5, 7.5);

    const longAccel = (speed - this.lastSpeed) / dt;
    const latAccel = (latVel - this.lastLatVel) / dt;
    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.lastLongAccel = clamp(longAccel, -40, 40);

    // RPM rockets near redline during standing burnouts & donuts!
    const gIdx = clamp(Math.abs(this.gear) - 1, 0, numGears - 1);
    const gMax =
      this.gear === -1
        ? Math.max(10, params.maxReverseSpeedMps)
        : (gearMaxSpeeds[gIdx] ?? topSpeedLimit) * topSpeedScale;
    const rpmRatio =
      this.gear === 0 || params.revBlip
        ? params.revBlip ? 0.88 : clamp(params.throttle * 0.82, 0, 0.92)
        : isStandingBurnout
          ? clamp(0.68 + params.throttle * 0.31, 0.55, 0.99)
          : isDonutIntent
            ? clamp(0.55 + params.throttle * 0.40 + Math.abs(yawRate) * 0.06, 0.45, 0.98)
            : clamp(0.14 + 0.86 * (Math.abs(speed) / Math.max(1, gMax)) + params.throttle * 0.05, 0.14, 1.0);
    const targetRpm = 840 + rpmRatio * 6000;
    this.rpm = damp(this.rpm, targetRpm, isBurnoutOrDonut ? 18.0 : 12.0, dt);

    let travelSum = 0;
    let maxSideImpulse = 0;
    let brakeLockSum = 0;
    let contactCount = 0;
    const burnoutOmega = isStandingBurnout ? 46 * params.throttle : isDonutIntent ? 34 * params.throttle : 0;
    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const hasContact = this.vehicle.wheelIsInContact(i);
      if (hasContact) contactCount += 1;
      const sLen = this.vehicle.wheelSuspensionLength(i) ?? this.currentEqLen;
      const travel = clamp(this.currentEqLen - sLen, -0.22, 0.26);
      let omega = speed / Math.max(0.18, this.wheelRadii[i]);
      if (burnoutOmega > 0) {
        if ((this.drivetrain !== 'fwd' && !isFront) || (this.drivetrain === 'fwd' && isFront)) {
          omega = Math.max(Math.abs(omega), burnoutOmega);
        } else if (isStandingBurnout && this.drivetrain !== 'fwd' && isFront) {
          omega = 0;
        }
      }
      const sideImp = hasContact ? Math.abs(this.vehicle.wheelSideImpulse(i) ?? 0) : 0;

      this.wheelOmegaOut[i] = Number.isFinite(omega) ? omega : 0;
      this.wheelTravelOut[i] = Number.isFinite(travel) ? travel : 0;
      this.wheelContactOut[i] = hasContact;
      travelSum += this.wheelTravelOut[i];
      if (sideImp > maxSideImpulse) maxSideImpulse = sideImp;
      if (params.brake > 0.45 && Math.abs(speed) > 4.0) brakeLockSum += 0.22;
    }

    const bodyCenterLocalY = this.wheelRadiusAvg + this.currentEqLen - this.wheelAttachY;
    const expectedBodyY = params.avgGroundY + bodyCenterLocalY;
    const bodyHeightAboveGround = Math.max(supportYPost * 0.92, postPos.y - params.avgGroundY);
    const bodyOffsetY = clamp(postPos.y - expectedBodyY, -0.45, 5.0);
    const fullPitch = Math.asin(clamp(-bfY, -1, 1)) - Math.asin(clamp(-fy, -1, 1));
    const fullRoll = Math.asin(clamp(blY, -1, 1)) - Math.asin(clamp(ly, -1, 1));
    const slipRadAbs = Math.abs(Math.atan2(latVel, Math.max(1.5, Math.abs(speed))));
    const normSlip = clamp(slipRadAbs / 0.42, 0, 1);

    const burnoutSlip = isStandingBurnout
      ? clamp(0.92 * params.throttle, 0, 1)
      : isDonutIntent
        ? clamp(0.78 * params.throttle + Math.abs(yawRate) * 0.12, 0, 1)
        : params.throttle > 0.3 && Math.abs(speed) < 12
          ? 0.32 * params.throttle * launchSpinScale
          : 0;

    const res = this.result;
    res.speed = speed;
    res.latVel = latVel;
    res.yawRate = yawRate;
    res.longAccel = clamp(longAccel, -40, 40);
    res.latAccel = clamp(latAccel, -40, 40);
    res.rpm = this.rpm;
    res.gear = this.gear;
    res.pitchRad = fullPitch;
    res.rollRad = fullRoll;
    res.bodyOffsetY = bodyOffsetY;
    res.bodyHeightAboveGround = bodyHeightAboveGround;
    res.bodyCenterLocalY = bodyCenterLocalY;
    res.isFlipped = buY < 0.35;
    res.isBurnoutOrDonut = isBurnoutOrDonut;
    res.isAirborne = contactCount === 0;
    res.deltaPosX = postPos.x - curPosPre.x;
    res.deltaPosZ = postPos.z - curPosPre.z;
    res.heaveOffset = bodyOffsetY + travelSum * 0.02;
    res.wheelspinSlip = clamp(burnoutSlip, 0, 1);
    res.slipRatio = clamp(Math.max(res.wheelspinSlip, maxSideImpulse / Math.max(1, this.spec.mass * 2.2)), 0, 1);
    res.slipAngleFront = clamp(normSlip * (isDonutIntent ? 0.85 : 0.6), 0, 1);
    res.slipAngleRear = clamp(Math.max(isBurnoutOrDonut ? 0.92 : 0, normSlip * (isDrift ? 1.15 : 0.9)), 0, 1);
    res.brakeLock = clamp(brakeLockSum, 0, 1);
    return res;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.world.removeVehicleController(this.vehicle);
      this.world.removeRigidBody(this.carBody);
      this.world.removeRigidBody(this.floorBody);
    } catch {
      // Ignore teardown errors during hot reload / rapid car switches
    }
    releaseSharedWorld();
  }
}
