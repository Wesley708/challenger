import RAPIER from '@dimforge/rapier3d-compat';
import type {
  CarHandlingTuning,
  DriveMode,
  TransmissionMode,
  VehicleSpec,
} from '../vehicles/vehicleSpecs';
import type { EngineNativeParams } from './vehiclePhysicsEngine';

const ROAD_SLAB_HALF_W = 50;
const ROAD_SLAB_HALF_L = 50;
const ROAD_SLAB_HALF_H = 0.5;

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
 * Fully independent Rapier 3D DynamicRayCastVehicleController physics engine.
 * Runs its own isolated RAPIER.World, rigid-body chassis, 4-wheel raycast suspension,
 * independent gearbox/RPM model, steering ramp, braking, reverse, off-road grip, and ESC.
 */
export class RapierVehiclePhysics {
  private readonly R: typeof RAPIER;
  private readonly spec: VehicleSpec;
  private readonly drivetrain: 'rwd' | 'fwd' | 'awd';
  private readonly isNpc: boolean;

  private world: RAPIER.World;
  private floorBody: RAPIER.RigidBody;
  private carBody: RAPIER.RigidBody;
  private carColliderHandle: number;
  private vehicle: RAPIER.DynamicRayCastVehicleController;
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
  private lastMaxTravelScale = 1.0;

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

    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.integrationParameters.dt = 1 / 60;

    // Single wide oriented static road slab (zero seams, rock-solid raycast hits)
    this.floorBody = this.world.createRigidBody(
      R.RigidBodyDesc.fixed().setTranslation(0, -ROAD_SLAB_HALF_H, 0),
    );
    this.world.createCollider(
      R.ColliderDesc.cuboid(ROAD_SLAB_HALF_W, ROAD_SLAB_HALF_H, ROAD_SLAB_HALF_L)
        .setFriction(1.0)
        .setRestitution(0.0),
      this.floorBody,
    );

    const boxW = clamp(spec.physBoxSize[0] * 0.5, 0.72, 1.25);
    const boxH = clamp(spec.physBoxSize[1] * 0.34, 0.32, 0.55);
    const boxL = clamp(spec.physBoxSize[2] * 0.48, 1.85, 2.75);
    this.wheelRadiusAvg = (spec.frontRadius + spec.rearRadius) * 0.5;
    this.wheelAttachY = -boxH * 0.45;
    this.wheelRestLen = this.isOffroad ? 0.42 : isSuv ? 0.30 : 0.26;
    this.baseSuspStiffness = this.isOffroad ? 34 : isSuv ? 48 : 54;
    const expectedSag = (9.81 * 0.25) / this.baseSuspStiffness;
    this.wheelEqLen = Math.max(0.12, this.wheelRestLen - expectedSag);
    this.baseFrontSteerRad = (clamp(spec.maxSteerDeg, 28, 42) * Math.PI) / 180;
    this.frontSplit = this.drivetrain === 'fwd' ? 0.65 : this.drivetrain === 'awd' ? 0.44 : 0.32;
    this.wheelRadii = [spec.frontRadius, spec.frontRadius, spec.rearRadius, spec.rearRadius];

    // Calibrated so 0-100 km/h sits around ~3.3-4.5s across the garage in Rapier
    const rawAccel = Math.max(13.5, spec.gearTorque[0] ?? 14.5);
    const accelMult =
      this.isOffroad ? 0.42 :
      isSuv ? 0.54 :
      spec.id === 'i30' ? 0.54 :
      0.56;
    this.peakEngineForce = spec.mass * rawAccel * accelMult;
    // Rapier setWheelBrake expects braking IMPULSE (N·s per sub-step), scaled by subDt inside step().
    // Store target deceleration force (N) here and multiply by subDt when applying.
    // Front-biased EBD ratio keeps hard trail-braking stable without rear lock-up snap oversteer.
    this.baseBrakeFront = spec.mass * 12.0;
    this.baseBrakeRear = spec.mass * 4.2;
    this.baseHandbrake = spec.mass * 13.5;

    const comY = this.isOffroad ? -0.18 : isSuv ? -0.24 : -0.32;
    const startY = this.wheelRadiusAvg + this.wheelEqLen - this.wheelAttachY;
    this.carBody = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(0, startY, 0)
        .setLinearDamping(0.02)
        .setAngularDamping(0.22)
        .setCanSleep(false),
    );
    const carCol = this.world.createCollider(
      R.ColliderDesc.cuboid(boxW, boxH, boxL)
        .setMassProperties(
          spec.mass,
          { x: 0, y: comY, z: 0 },
          { x: spec.mass * 2.2, y: spec.yawInertia, z: spec.mass * 1.1 },
          { x: 0, y: 0, z: 0, w: 1 },
        )
        .setFriction(0.08)
        .setRestitution(0.0),
      this.carBody,
    );
    this.carColliderHandle = carCol.handle;
    this.filterPredicate = (col: RAPIER.Collider) => col.handle !== this.carColliderHandle;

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
      this.vehicle.setWheelMaxSuspensionForce(i, spec.mass * 28);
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
    const targetBodyY = avgGroundY + this.wheelRadiusAvg + this.wheelEqLen - this.wheelAttachY;

    this.floorBody.setTranslation({ x: posX, y: avgGroundY - ROAD_SLAB_HALF_H, z: posZ }, false);
    this.floorBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, false);
    this.carBody.setTranslation({ x: posX, y: targetBodyY, z: posZ }, true);
    this.carBody.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }, true);
    this.carBody.setLinvel({ x: sinY * speed + cosY * latVel, y: 0, z: cosY * speed - sinY * latVel }, true);
    this.carBody.setAngvel({ x: 0, y: yawRate, z: 0 }, true);

    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.initializedPose = true;
  }

  /** Called only when an actual external collision / wall graze / prop impact occurs. */
  public syncExternalVelocities(speed: number, latVel: number, yawRate: number, yaw: number): void {
    if (this.disposed || !this.initializedPose) return;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const lv = this.carBody.linvel();
    const av = this.carBody.angvel();
    this.carBody.setLinvel(
      {
        x: sinY * speed + cosY * latVel,
        y: clamp(lv.y, -4, 4),
        z: cosY * speed - sinY * latVel,
      },
      true,
    );
    this.carBody.setAngvel({ x: clamp(av.x, -1.2, 1.2), y: yawRate, z: clamp(av.z, -1.2, 1.2) }, true);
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
    this.wheelOmegaOut.fill(0);
    this.wheelTravelOut.fill(0);
    this.wheelContactOut.fill(true);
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

    // 2. Resync chassis only if external collision / teleport moved it significantly
    const curPos = this.carBody.translation();
    const xzDrift = Math.hypot(params.posX - curPos.x, params.posZ - curPos.z);
    const minY = params.avgGroundY + this.wheelRadiusAvg - 0.1;
    const maxY = params.avgGroundY + this.wheelRadiusAvg + this.wheelEqLen + 1.4;
    if (xzDrift > 0.04 || curPos.y < minY || curPos.y > maxY) {
      this.carBody.setTranslation({ x: params.posX, y: clamp(curPos.y, minY, maxY), z: params.posZ }, true);
    }

    // 3. Independent steering smoothing & speed-sensitive lock cap
    const isDrift = params.driveMode === 'drift' && !this.isNpc;
    const isSport = params.driveMode === 'sport';
    const rawSteer = clamp(params.steerInput, -1, 1);
    const linW = clamp(tune.steerLinearity, 0.15, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linW * Math.abs(rawSteer) + (1 - linW) * rawSteer * rawSteer);
    const steerRate = (Math.abs(rawSteer) < 0.05 ? 16.0 : 12.8) * clamp(tune.steerSpeedScale, 0.6, 1.6);
    this.steerState = damp(this.steerState, shapedSteer, steerRate, dt);

    // Use Rapier's own body rotation basis so velocity/aero/ESC stay 100% self-consistent
    const curRot = this.carBody.rotation();
    const curFx = 2 * (curRot.x * curRot.z + curRot.w * curRot.y);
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

    const targetLat =
      (isDrift ? 14.5 : isSport ? 14.2 : 12.6) * clamp(tune.highSpeedSteerAuthority, 0.65, 1.35);
    const speedExtraFade = clamp(1.0 - absSpd / 45.0, 0.15, 1.0);
    const lockCap =
      absSpd > 5.0 && curFwdSpd >= -0.5
        ? Math.min(
            this.baseFrontSteerRad,
            Math.atan2(this.spec.wheelbase * targetLat, Math.max(1.0, vSq)) +
              (isDrift ? 0.032 : isSport ? 0.016 : 0.012) * speedExtraFade +
              (params.handbrake ? 0.08 * speedExtraFade : 0.0),
          )
        : this.baseFrontSteerRad;
    const steerAngle = clamp(
      this.steerState * lockCap * tune.steerAngleScale,
      -this.baseFrontSteerRad,
      this.baseFrontSteerRad,
    );
    this.vehicle.setWheelSteering(0, steerAngle);
    this.vehicle.setWheelSteering(1, steerAngle);

    // 4. Independent suspension & tire friction update per wheel (off-road + drive mode + drift + native Rapier params)
    const native = params.nativeParams;
    const compScale = native ? clamp(native.compressionDampingScale, 0.5, 1.8) : 1.0;
    const relaxScale = native ? clamp(native.relaxationDampingScale, 0.5, 1.8) : 1.0;
    const slipScale = native ? clamp(native.frictionSlipScale, 0.6, 1.5) : 1.0;
    const sideFricScale = native ? clamp(native.sideFrictionScale, 0.6, 1.5) : 1.0;
    const travelScale = native ? clamp(native.maxTravelScale, 0.6, 1.6) : 1.0;
    const travelChanged = Math.abs(travelScale - this.lastMaxTravelScale) > 0.005;
    if (travelChanged) this.lastMaxTravelScale = travelScale;

    const suspStiff = this.baseSuspStiffness * clamp(tune.suspensionStiffnessScale, 0.65, 1.45);
    const compDamp = 2 * Math.sqrt(suspStiff) * 0.55 * compScale;
    const relaxDamp = 2 * Math.sqrt(suspStiff) * 0.65 * relaxScale;
    const modeGrip = isDrift ? 0.96 : isSport ? 1.08 : 1.0;
    const baseSlip =
      (this.isOffroad ? 1.85 : 2.05) *
      clamp(0.92 + (tune.lateralGripScale - 1.0) * 0.35, 0.78, 1.25) *
      modeGrip *
      slipScale;

    for (let i = 0; i < 4; i++) {
      const off = clamp(params.wheels[i].offRoadBlend, 0, 1);
      const offMult = 1.0 - off * (1.0 - clamp(this.spec.offRoadRetention * tune.offRoadGripScale, 0.52, 0.98));
      const rearDriftMult =
        isDrift && i >= 2 ? clamp(0.74 / Math.max(0.65, tune.driftSlideScale), 0.62, 0.86) : 1.0;
      const sideStiff = (i < 2 ? (isDrift ? 1.0 : 0.98) : isDrift ? 0.8 : 1.15) * sideFricScale;

      this.vehicle.setWheelSuspensionStiffness(i, suspStiff);
      this.vehicle.setWheelSuspensionCompression(i, compDamp);
      this.vehicle.setWheelSuspensionRelaxation(i, relaxDamp);
      this.vehicle.setWheelFrictionSlip(i, baseSlip * offMult * rearDriftMult);
      this.vehicle.setWheelSideFrictionStiffness(i, sideStiff);
      if (travelChanged) {
        this.vehicle.setWheelMaxSuspensionTravel(i, this.baseMaxTravel * travelScale);
      }
    }

    // 5. Independent Gearbox, Engine Force, Brake & Reverse
    const numGears = this.spec.gearRatios.length;
    const gearMaxSpeeds = this.spec.gearMaxSpeeds;
    const topSpeedLimit = params.speedLimitMps;
    let engineForce = 0;
    let brakeFront = 0;
    let brakeRear = 0;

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

    this.vehicle.setWheelEngineForce(0, engineForce * this.frontSplit * 0.5);
    this.vehicle.setWheelEngineForce(1, engineForce * this.frontSplit * 0.5);
    this.vehicle.setWheelEngineForce(2, engineForce * (1 - this.frontSplit) * 0.5);
    this.vehicle.setWheelEngineForce(3, engineForce * (1 - this.frontSplit) * 0.5);

    const steps = dt > 0.022 ? 2 : 1;
    const subDt = dt / steps;

    // Cornering Brake Control (EBD/ABS): ease rear brake slightly when sliding laterally
    const absSlipDegNow = Math.abs((Math.atan2(curLatVel, Math.max(2.0, absSpd)) * 180) / Math.PI);
    const cbcScale =
      !params.handbrake && absSpd > 6.0 && absSlipDegNow > 2.5
        ? clamp(1.0 - (absSlipDegNow - 2.5) / 14.0, 0.35, 1.0)
        : 1.0;

    // Rapier setWheelBrake takes max braking impulse (N·s) applied per sub-step
    const brakeFrontImp = brakeFront * subDt;
    const brakeRearImp = (params.handbrake ? brakeRear : brakeRear * cbcScale) * subDt;
    this.vehicle.setWheelBrake(0, brakeFrontImp * 0.5);
    this.vehicle.setWheelBrake(1, brakeFrontImp * 0.5);
    this.vehicle.setWheelBrake(2, brakeRearImp * 0.5);
    this.vehicle.setWheelBrake(3, brakeRearImp * 0.5);

    // 6. Aero drag, downforce & restoring ESC torque (in Rapier body frame)
    this.carBody.resetForces(false);
    this.carBody.resetTorques(false);
    if (vSq > 1.0) {
      const dragScale = 1.0 - clamp(params.draftFactor, 0, 0.6) * 0.35;
      const aeroDrag = 0.38 * vSq * dragScale;
      const downforce = (this.isOffroad ? 0.9 : 1.85) * vSq;
      const dirSign = curFwdSpd >= 0 ? -1 : 1;
      this.carBody.addForce(
        { x: bodySinY * aeroDrag * dirSign, y: -downforce, z: bodyCosY * aeroDrag * dirSign },
        true,
      );
    }
    if (!params.handbrake && absSpd > 6.5) {
      const brakingBoost = params.brake > 0.25 ? 1.35 : 1.0;
      const escGain =
        (isDrift ? 0.72 : isSport ? 1.0 : 1.08) *
        brakingBoost *
        clamp(tune.stabilityControl, 0.15, 1.5);
      const desiredYaw = clamp((curFwdSpd * Math.tan(steerAngle)) / this.spec.wheelbase, -1.55, 1.55);
      const excessYaw = curAv.y - desiredYaw;
      let torqY = 0;
      if (Math.abs(excessYaw) > 0.08) {
        torqY -= excessYaw * this.spec.mass * 6.5 * escGain;
      }
      const slipRad = Math.atan2(curLatVel, Math.max(2.0, absSpd));
      const slipDeg = Math.abs((slipRad * 180) / Math.PI);
      const slipStartDeg = isDrift ? 13.0 : 4.5;
      if (slipDeg > slipStartDeg) {
        torqY +=
          Math.sign(slipRad) *
          clamp((slipDeg - slipStartDeg) / 9.0, 0, 1.8) *
          this.spec.mass *
          (isDrift ? 9.5 : 10.5) *
          escGain;
      }
      if (Math.abs(torqY) > 1.0) {
        this.carBody.addTorque({ x: 0, y: torqY, z: 0 }, true);
      }
    }

    // 7. Step Rapier 3D raycast vehicle + world
    this.world.integrationParameters.dt = subDt;
    for (let s = 0; s < steps; s++) {
      this.vehicle.updateVehicle(subDt, undefined, undefined, this.filterPredicate);
      this.world.step();
    }

    // 8. Read back Rapier vehicle state completely independently
    const postLv = this.carBody.linvel();
    const postAv = this.carBody.angvel();
    const postRot = this.carBody.rotation();
    const postPos = this.carBody.translation();

    const qx = postRot.x;
    const qy = postRot.y;
    const qz = postRot.z;
    const qw = postRot.w;
    const bfX = 2 * (qx * qz + qw * qy);
    const bfY = 2 * (qy * qz - qw * qx);
    const bfZ = 1 - 2 * (qx * qx + qy * qy);
    const blY = 2 * (qx * qy + qw * qz);

    const rapYaw = Math.atan2(bfX, bfZ);
    const sinRY = Math.sin(rapYaw);
    const cosRY = Math.cos(rapYaw);
    const rawSpeed = postLv.x * sinRY + postLv.z * cosRY;
    const rawLatVel = postLv.x * cosRY - postLv.z * sinRY;
    const speed = clamp(rawSpeed, -params.maxReverseSpeedMps, params.speedLimitMps);
    const latVel = clamp(rawLatVel, -38, 38);
    const yawRate = clamp(postAv.y, -4.0, 4.0);

    const longAccel = (speed - this.lastSpeed) / dt;
    const latAccel = (latVel - this.lastLatVel) / dt;
    this.lastSpeed = speed;
    this.lastLatVel = latVel;

    // RPM derived directly from Rapier's current gear & wheel speed
    const gIdx = clamp(Math.abs(this.gear) - 1, 0, numGears - 1);
    const gMax = this.gear === -1 ? Math.max(10, params.maxReverseSpeedMps) : gearMaxSpeeds[gIdx] ?? topSpeedLimit;
    const rpmRatio =
      this.gear === 0 || params.revBlip
        ? params.revBlip ? 0.85 : clamp(params.throttle * 0.78, 0, 0.9)
        : clamp(0.14 + 0.86 * (Math.abs(speed) / Math.max(1, gMax)) + params.throttle * 0.05, 0.14, 1.0);
    const targetRpm = 840 + rpmRatio * 5900;
    this.rpm = damp(this.rpm, targetRpm, 12.0, dt);

    let travelSum = 0;
    let maxSideImpulse = 0;
    let brakeLockSum = 0;
    for (let i = 0; i < 4; i++) {
      const hasContact = this.vehicle.wheelIsInContact(i);
      const sLen = this.vehicle.wheelSuspensionLength(i) ?? this.wheelEqLen;
      const travel = clamp(this.wheelEqLen - sLen, -0.18, 0.22);
      const omega = speed / Math.max(0.18, this.wheelRadii[i]);
      const sideImp = hasContact ? Math.abs(this.vehicle.wheelSideImpulse(i) ?? 0) : 0;

      this.wheelOmegaOut[i] = Number.isFinite(omega) ? omega : 0;
      this.wheelTravelOut[i] = Number.isFinite(travel) ? travel : 0;
      this.wheelContactOut[i] = hasContact;
      travelSum += this.wheelTravelOut[i];
      if (sideImp > maxSideImpulse) maxSideImpulse = sideImp;
      if (params.brake > 0.45 && Math.abs(speed) > 4.0) brakeLockSum += 0.22;
    }

    const expectedBodyY = params.avgGroundY + this.wheelRadiusAvg + this.wheelEqLen - this.wheelAttachY;
    const heaveOffset = clamp(postPos.y - expectedBodyY, -0.16, 0.18);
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
    res.pitchRad = clamp(relPitch, -0.12, 0.12);
    res.rollRad = clamp(relRoll, -0.14, 0.14);
    res.heaveOffset = heaveOffset + travelSum * 0.02;
    res.wheelspinSlip = clamp(params.throttle > 0.3 && Math.abs(speed) < 12 ? 0.28 * params.throttle : 0, 0, 1);
    res.slipRatio = clamp(Math.max(res.wheelspinSlip, maxSideImpulse / Math.max(1, this.spec.mass * 2.5)), 0, 1);
    res.slipAngleFront = clamp(normSlip * 0.6, 0, 1);
    res.slipAngleRear = clamp(normSlip * (isDrift ? 1.1 : 0.85), 0, 1);
    res.brakeLock = clamp(brakeLockSum, 0, 1);
    return res;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.world.removeVehicleController(this.vehicle);
      this.world.free();
    } catch {
      // Ignore teardown errors during hot reload / rapid car switches
    }
  }
}
