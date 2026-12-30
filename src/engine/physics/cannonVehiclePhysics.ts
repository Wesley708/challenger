import * as CANNON from 'cannon-es';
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

export interface CannonWheelInput {
  worldX: number;
  worldZ: number;
  groundY: number;
  offRoadBlend: number;
  curbFactor: number;
}

export interface CannonStepParams {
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
  wheels: readonly [CannonWheelInput, CannonWheelInput, CannonWheelInput, CannonWheelInput];
}

export interface CannonStepResult {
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
 * Fully independent Cannon-es (pure JS/TS rigid-body) RaycastVehicle physics engine.
 * Runs its own isolated CANNON.World, offset low-CoM chassis body, 4-wheel RaycastVehicle
 * suspension, roll influence, independent gearbox/RPM, Cornering Brake Control (EBD/ABS),
 * off-road grip, steering ramp, aero drag/downforce, and body-frame ESC.
 */
export class CannonVehiclePhysics {
  private readonly spec: VehicleSpec;
  private readonly drivetrain: 'rwd' | 'fwd' | 'awd';
  private readonly isNpc: boolean;
  private readonly isOffroad: boolean;

  private readonly world: CANNON.World;
  private readonly floorBody: CANNON.Body;
  private readonly carBody: CANNON.Body;
  private readonly vehicle: CANNON.RaycastVehicle;
  private readonly asphaltMat: CANNON.Material;
  private readonly offroadMat: CANNON.Material;
  private readonly asphaltContact: CANNON.ContactMaterial;
  private readonly offroadContact: CANNON.ContactMaterial;
  private readonly tmpForce = new CANNON.Vec3();
  private readonly tmpTorque = new CANNON.Vec3();
  private readonly tmpRelPt = new CANNON.Vec3();

  private readonly wheelRestLen: number;
  private readonly wheelEqLen: number;
  private readonly wheelAttachY: number;
  private readonly wheelRadiusAvg: number;
  private readonly baseFrontSteerRad: number;
  private readonly baseSuspStiffness: number;
  private readonly baseRollInfluence: number;
  private readonly frontSplit: number;
  private readonly peakEngineForce: number;
  private readonly baseBrakeFront: number;
  private readonly baseBrakeRear: number;
  private readonly baseBrakeTotal: number;
  private readonly baseHandbrake: number;
  private readonly baseMaxSuspForce: number;
  private readonly wheelRadii: [number, number, number, number];
  private readonly baseMaxTravel: number;
  private lastLongAccel = 0;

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
  private readonly result: CannonStepResult = {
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

  constructor(spec: VehicleSpec, isNpc = false) {
    this.spec = spec;
    this.drivetrain = resolveDrivetrain(spec);
    this.isNpc = isNpc;
    this.isOffroad = spec.id === 'baja_buggy';
    const isSuv = spec.id === 'urus';

    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -9.81, 0),
    });
    // Only 2 bodies exist in this isolated world (floor + chassis); NaiveBroadphase is faster
    // and avoids stale cached AABBs when the moving road slab tracks the car across the map.
    this.world.broadphase = new CANNON.NaiveBroadphase();
    this.world.defaultContactMaterial.friction = 0.2;
    this.world.defaultContactMaterial.restitution = 0.0;

    // Dedicated ContactMaterials for asphalt vs off-road surface interactions
    const chassisMat = new CANNON.Material('cannonChassis');
    this.asphaltMat = new CANNON.Material('cannonAsphalt');
    this.offroadMat = new CANNON.Material('cannonOffroad');
    this.asphaltContact = new CANNON.ContactMaterial(chassisMat, this.asphaltMat, {
      friction: 0.25,
      restitution: 0.0,
    });
    this.offroadContact = new CANNON.ContactMaterial(chassisMat, this.offroadMat, {
      friction: 0.42,
      restitution: 0.0,
    });
    this.world.addContactMaterial(this.asphaltContact);
    this.world.addContactMaterial(this.offroadContact);
    if (this.world.solver instanceof CANNON.GSSolver) {
      this.world.solver.iterations = 10;
    }

    // Single wide oriented static road slab (zero seams, rock-solid raycast hits)
    this.floorBody = new CANNON.Body({
      mass: 0,
      material: this.asphaltMat,
      shape: new CANNON.Box(new CANNON.Vec3(ROAD_SLAB_HALF_W, ROAD_SLAB_HALF_H, ROAD_SLAB_HALF_L)),
      position: new CANNON.Vec3(0, -ROAD_SLAB_HALF_H, 0),
    });
    this.world.addBody(this.floorBody);

    // Chassis with offset low center of mass
    const boxW = clamp(spec.physBoxSize[0] * 0.5, 0.72, 1.25);
    const boxH = clamp(spec.physBoxSize[1] * 0.34, 0.32, 0.55);
    const boxL = clamp(spec.physBoxSize[2] * 0.48, 1.85, 2.75);
    this.wheelRadiusAvg = (spec.frontRadius + spec.rearRadius) * 0.5;
    this.wheelRestLen = this.isOffroad ? 0.44 : isSuv ? 0.34 : 0.3;
    this.baseSuspStiffness = this.isOffroad ? 30 : isSuv ? 40 : 44;
    const expectedSag = (9.81 * 0.25) / this.baseSuspStiffness;
    this.wheelEqLen = Math.max(0.12, this.wheelRestLen - expectedSag);
    const comOffsetY = this.isOffroad ? 0.2 : isSuv ? 0.28 : 0.36;
    this.wheelAttachY = comOffsetY - boxH * 0.45;
    this.baseRollInfluence = this.isOffroad ? 0.2 : isSuv ? 0.16 : 0.12;
    this.baseFrontSteerRad = (clamp(spec.maxSteerDeg, 28, 42) * Math.PI) / 180;
    this.frontSplit = this.drivetrain === 'fwd' ? 0.65 : this.drivetrain === 'awd' ? 0.44 : 0.32;
    this.wheelRadii = [spec.frontRadius, spec.frontRadius, spec.rearRadius, spec.rearRadius];

    const rawAccel = Math.max(13.5, spec.gearTorque[0] ?? 14.5);
    const accelMult =
      this.isOffroad ? 0.42 :
      isSuv ? 0.54 :
      spec.id === 'i30' ? 0.54 :
      0.56;
    this.peakEngineForce = spec.mass * rawAccel * accelMult;
    this.baseBrakeFront = spec.mass * 0.22;
    this.baseBrakeRear = spec.mass * 0.08;
    this.baseBrakeTotal = this.baseBrakeFront + this.baseBrakeRear;
    this.baseHandbrake = spec.mass * 0.3;
    this.baseMaxSuspForce = spec.mass * 32;

    const startY = this.wheelRadiusAvg + this.wheelEqLen - this.wheelAttachY;
    this.carBody = new CANNON.Body({
      mass: spec.mass,
      material: chassisMat,
      linearDamping: 0.02,
      angularDamping: 0.22,
      allowSleep: false,
      position: new CANNON.Vec3(0, startY, 0),
    });
    this.carBody.addShape(
      new CANNON.Box(new CANNON.Vec3(boxW, boxH, boxL)),
      new CANNON.Vec3(0, comOffsetY, 0),
    );
    this.carBody.updateMassProperties();

    this.vehicle = new CANNON.RaycastVehicle({
      chassisBody: this.carBody,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2,
    });

    const wheelDefs = [
      { x: spec.frontHalfTrack, z: spec.frontTireZ, r: spec.frontRadius, isFront: true },
      { x: -spec.frontHalfTrack, z: spec.frontTireZ, r: spec.frontRadius, isFront: true },
      { x: spec.rearHalfTrack, z: spec.rearTireZ, r: spec.rearRadius, isFront: false },
      { x: -spec.rearHalfTrack, z: spec.rearTireZ, r: spec.rearRadius, isFront: false },
    ];
    const compDamp = 2 * Math.sqrt(this.baseSuspStiffness) * 0.34;
    const relaxDamp = 2 * Math.sqrt(this.baseSuspStiffness) * 0.44;
    const maxTravel = this.isOffroad ? 0.38 : 0.26;
    this.baseMaxTravel = maxTravel;

    for (let i = 0; i < 4; i++) {
      const wd = wheelDefs[i];
      this.vehicle.addWheel({
        radius: wd.r,
        directionLocal: new CANNON.Vec3(0, -1, 0),
        axleLocal: new CANNON.Vec3(-1, 0, 0),
        chassisConnectionPointLocal: new CANNON.Vec3(wd.x, this.wheelAttachY, wd.z),
        suspensionRestLength: this.wheelRestLen,
        suspensionStiffness: this.baseSuspStiffness,
        dampingCompression: compDamp,
        dampingRelaxation: relaxDamp,
        frictionSlip: this.isOffroad ? 2.2 : 2.5,
        maxSuspensionTravel: maxTravel,
        maxSuspensionForce: spec.mass * 32,
        rollInfluence: this.baseRollInfluence,
        isFrontWheel: wd.isFront,
        useCustomSlidingRotationalSpeed: true,
        customSlidingRotationalSpeed: -30,
      });
    }
    this.vehicle.addToWorld(this.world);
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

    this.floorBody.position.set(posX, avgGroundY - ROAD_SLAB_HALF_H, posZ);
    this.floorBody.quaternion.set(0, 0, 0, 1);
    this.floorBody.aabbNeedsUpdate = true;
    this.floorBody.updateAABB();

    this.carBody.position.set(posX, targetBodyY, posZ);
    this.carBody.quaternion.set(0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5));
    this.carBody.velocity.set(sinY * speed + cosY * latVel, 0, cosY * speed - sinY * latVel);
    this.carBody.angularVelocity.set(0, yawRate, 0);
    this.carBody.wakeUp();

    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.initializedPose = true;
  }

  /** Called only when an actual external collision / wall graze / prop impact occurs. */
  public syncExternalVelocities(speed: number, latVel: number, yawRate: number, yaw: number): void {
    if (this.disposed || !this.initializedPose) return;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    this.carBody.velocity.set(
      sinY * speed + cosY * latVel,
      clamp(this.carBody.velocity.y, -4, 4),
      cosY * speed - sinY * latVel,
    );
    this.carBody.angularVelocity.set(
      clamp(this.carBody.angularVelocity.x, -1.2, 1.2),
      yawRate,
      clamp(this.carBody.angularVelocity.z, -1.2, 1.2),
    );
    this.carBody.wakeUp();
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
    this.lastLongAccel = 0;
    this.wheelOmegaOut.fill(0);
    this.wheelTravelOut.fill(0);
    this.wheelContactOut.fill(true);
  }

  public step(params: CannonStepParams): CannonStepResult {
    const dt = Math.max(1 / 240, Math.min(0.05, params.dt));
    const sinY = Math.sin(params.yaw);
    const cosY = Math.cos(params.yaw);
    const tune = params.tuning;

    if (!this.initializedPose) {
      this.syncPoseAndVelocity(params.posX, params.avgGroundY, params.posZ, params.yaw, 0, 0, 0);
    }
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);

    // 1. Orient single wide static road slab from 4-corner road heights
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

    this.floorBody.position.set(
      params.posX - nx * ROAD_SLAB_HALF_H,
      params.avgGroundY - ny * ROAD_SLAB_HALF_H,
      params.posZ - nz * ROAD_SLAB_HALF_H,
    );
    this.floorBody.quaternion.set(slabQ.x, slabQ.y, slabQ.z, slabQ.w);
    this.floorBody.aabbNeedsUpdate = true;
    this.floorBody.updateAABB();

    const native = params.nativeParams;
    const restLenScale = native ? clamp(native.cannonRestLengthScale, 0.65, 1.5) : 1.0;
    const suspStiffNow = this.baseSuspStiffness * clamp(tune.suspensionStiffnessScale, 0.65, 1.45);
    const curRestLen = this.wheelRestLen * restLenScale;
    const curEqLen = Math.max(0.12, curRestLen - (9.81 * 0.25) / suspStiffNow);

    // 2. Resync chassis only if external collision / teleport moved it significantly
    const xzDrift = Math.hypot(params.posX - this.carBody.position.x, params.posZ - this.carBody.position.z);
    const minY = params.avgGroundY + this.wheelRadiusAvg - 0.12;
    const maxY = params.avgGroundY + this.wheelRadiusAvg + curEqLen + 1.55;
    if (xzDrift > 0.04 || this.carBody.position.y < minY || this.carBody.position.y > maxY) {
      this.carBody.position.set(params.posX, clamp(this.carBody.position.y, minY, maxY), params.posZ);
    }

    // Use Cannon's own body rotation basis so velocity/aero/ESC stay 100% self-consistent
    const cq = this.carBody.quaternion;
    const curFx = 2 * (cq.x * cq.z + cq.w * cq.y);
    const curFz = 1 - 2 * (cq.x * cq.x + cq.y * cq.y);
    const curYawLen = Math.hypot(curFx, curFz) || 1;
    const bodySinY = curFx / curYawLen;
    const bodyCosY = curFz / curYawLen;

    const curLv = this.carBody.velocity;
    const curAv = this.carBody.angularVelocity;
    const curFwdSpd = curLv.x * bodySinY + curLv.z * bodyCosY;
    const curLatVel = curLv.x * bodyCosY - curLv.z * bodySinY;
    const absSpd = Math.abs(curFwdSpd);
    const vSq = absSpd * absSpd;

    // 3. Independent steering smoothing & speed-sensitive lock cap
    const isDrift = params.driveMode === 'drift' && !this.isNpc;
    const isSport = params.driveMode === 'sport';
    const rawSteer = clamp(params.steerInput, -1, 1);
    const linW = clamp(tune.steerLinearity, 0.15, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linW * Math.abs(rawSteer) + (1 - linW) * rawSteer * rawSteer);
    const steerRate = (Math.abs(rawSteer) < 0.05 ? 16.0 : 12.8) * clamp(tune.steerSpeedScale, 0.6, 1.6);
    this.steerState = damp(this.steerState, shapedSteer, steerRate, dt);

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
    const slipAngleRadNow = absSpd > 3.0 ? Math.atan2(curLatVel, Math.max(2.0, absSpd)) : 0;
    const counterAssistRad =
      absSpd > 6.5 && curFwdSpd > 2.0 && Math.abs(slipAngleRadNow) > 0.07
        ? clamp(
            -slipAngleRadNow * 0.28 * clamp(tune.counterSteerAssist, 0, 1.5),
            -0.28,
            0.28,
          )
        : 0;
    const steerAngle = clamp(
      this.steerState * lockCap * tune.steerAngleScale + counterAssistRad,
      -this.baseFrontSteerRad,
      this.baseFrontSteerRad,
    );
    this.vehicle.setSteeringValue(steerAngle, 0);
    this.vehicle.setSteeringValue(steerAngle, 1);

    // 4. Live Cannon-es solver, ContactMaterials, chassis damping & per-wheel native config
    const compScale = native ? clamp(native.compressionDampingScale, 0.5, 1.8) : 1.0;
    const relaxScale = native ? clamp(native.relaxationDampingScale, 0.5, 1.8) : 1.0;
    const slipScale = native ? clamp(native.frictionSlipScale, 0.6, 1.5) : 1.0;
    const rollInfScale = native ? clamp(native.rollInfluenceScale, 0.2, 2.0) : 1.0;
    const travelScale = native ? clamp(native.maxTravelScale, 0.6, 1.6) : 1.0;
    const maxSuspForceScale = native ? clamp(native.cannonMaxSuspForceScale, 0.5, 2.0) : 1.0;
    const slidingSpeedScale = native ? clamp(native.cannonSlidingSpeedScale, 0.2, 2.0) : 1.0;
    const linDampScale = native ? clamp(native.cannonLinearDampingScale, 0.0, 4.0) : 1.0;
    const angDampScale = native ? clamp(native.cannonAngularDampingScale, 0.2, 2.5) : 1.0;
    const solverIters = native ? Math.round(clamp(native.cannonSolverIterations, 4, 24)) : 10;
    const asphaltFricScale = native ? clamp(native.cannonAsphaltFrictionScale, 0.3, 2.0) : 1.0;
    const offroadFricScale = native ? clamp(native.cannonOffroadFrictionScale, 0.3, 2.0) : 1.0;
    const driveBiasOff = native ? clamp(native.cannonDriveBiasOffset, -0.35, 0.35) : 0.0;
    const brakeBiasFront = native ? clamp(native.cannonBrakeBiasFront, 0.35, 0.9) : 0.73;
    const aeroDragScale = native ? clamp(native.cannonAeroDragScale, 0.5, 1.8) : 1.0;
    const downforceScale = native ? clamp(native.cannonDownforceScale, 0.4, 2.0) : 1.0;
    const frontGripScale = native ? clamp(native.cannonFrontGripScale, 0.7, 1.3) : 1.0;
    const rearGripScale = native ? clamp(native.cannonRearGripScale, 0.7, 1.3) : 1.0;
    const arbFrontScale = native ? clamp(native.cannonAntiRollFrontScale, 0.0, 2.0) : 1.0;
    const arbRearScale = native ? clamp(native.cannonAntiRollRearScale, 0.0, 2.0) : 1.0;

    if (this.world.solver instanceof CANNON.GSSolver && this.world.solver.iterations !== solverIters) {
      this.world.solver.iterations = solverIters;
    }
    this.carBody.linearDamping = 0.02 * linDampScale;
    this.carBody.angularDamping = 0.22 * angDampScale;
    this.asphaltContact.friction = 0.25 * asphaltFricScale;
    this.offroadContact.friction = 0.42 * offroadFricScale;

    let offSum = 0;
    for (let i = 0; i < 4; i++) offSum += clamp(params.wheels[i].offRoadBlend, 0, 1);
    const targetFloorMat = offSum * 0.25 > 0.35 ? this.offroadMat : this.asphaltMat;
    if (this.floorBody.material !== targetFloorMat) {
      this.floorBody.material = targetFloorMat;
    }

    const compDamp = 2 * Math.sqrt(suspStiffNow) * 0.34 * compScale;
    const relaxDamp = 2 * Math.sqrt(suspStiffNow) * 0.44 * relaxScale;
    const modeGrip = isDrift ? 0.96 : isSport ? 1.1 : 1.0;
    const baseSlip =
      (this.isOffroad ? 2.2 : 2.5) *
      clamp(0.92 + (tune.lateralGripScale - 1.0) * 0.35, 0.78, 1.25) *
      modeGrip *
      slipScale;

    // Longitudinal weight transfer & trail-braking turn-in modulation
    const wtShift = clamp((this.lastLongAccel / 14.0) * 0.14 * clamp(tune.weightTransferScale, 0.4, 1.6), -0.18, 0.18);
    const trailBrakeBoost =
      params.brake > 0.12 && Math.abs(this.steerState) > 0.1 && curFwdSpd > 6.0 && !params.handbrake
        ? clamp(params.brake * Math.abs(this.steerState) * 0.16 * clamp(tune.trailBrakeTurnIn, 0, 1.8), 0, 0.22)
        : 0;
    const launchSpinDrop =
      params.throttle > 0.45 && Math.abs(this.gear) <= 2 && absSpd < 16.0
        ? clamp(0.18 * params.throttle * clamp(tune.launchWheelspinScale, 0, 1.6), 0, 0.36)
        : 0;
    const activeFrontSplit = clamp(this.frontSplit + driveBiasOff, 0.0, 1.0);

    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const off = clamp(params.wheels[i].offRoadBlend, 0, 1);
      const offMult = 1.0 - off * (1.0 - clamp(this.spec.offRoadRetention * tune.offRoadGripScale, 0.52, 0.98));
      const rearDriftMult =
        isDrift && !isFront ? clamp(0.68 / Math.max(0.65, tune.driftSlideScale), 0.54, 0.82) : 1.0;
      const axleGrip = isFront ? frontGripScale : rearGripScale;
      const weightMult = isFront ? 1.0 - wtShift + trailBrakeBoost : 1.0 + wtShift - trailBrakeBoost * 0.45;
      const drivenShare = isFront ? activeFrontSplit : 1.0 - activeFrontSplit;
      const spinMult = 1.0 - launchSpinDrop * drivenShare;

      const wi = this.vehicle.wheelInfos[i];
      wi.suspensionRestLength = curRestLen;
      wi.suspensionStiffness = suspStiffNow;
      wi.dampingCompression = compDamp;
      wi.dampingRelaxation = relaxDamp;
      wi.frictionSlip = baseSlip * axleGrip * offMult * rearDriftMult * clamp(weightMult, 0.72, 1.32) * spinMult;
      wi.rollInfluence = this.baseRollInfluence * (isDrift ? 1.1 : 1.0) * rollInfScale;
      wi.maxSuspensionTravel = this.baseMaxTravel * travelScale;
      wi.maxSuspensionForce = this.baseMaxSuspForce * maxSuspForceScale;
      wi.customSlidingRotationalSpeed = -30 * slidingSpeedScale;
    }

    // 5. Independent Gearbox, Engine Force, Brake Bias & Reverse
    const numGears = this.spec.gearRatios.length;
    const gearMaxSpeeds = this.spec.gearMaxSpeeds;
    const topSpeedScale = clamp(tune.topSpeedScale, 0.7, 1.4);
    const topSpeedLimit = params.speedLimitMps;
    const brakeFrontBase = this.baseBrakeTotal * brakeBiasFront;
    const brakeRearBase = this.baseBrakeTotal * (1.0 - brakeBiasFront);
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
        brakeFront = brakeFrontBase * tune.brakeForceScale * params.throttle;
        brakeRear = brakeRearBase * tune.brakeForceScale * params.throttle;
      } else if (params.brake > 0.04 && curFwdSpd > 0.6 && !params.handbrake) {
        brakeFront = brakeFrontBase * tune.brakeForceScale * params.brake;
        brakeRear = brakeRearBase * tune.brakeForceScale * params.brake;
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
          if (this.gear < numGears && curFwdSpd > gearMaxSpeeds[this.gear - 1] * topSpeedScale * (isSport ? 0.96 : 0.9)) {
            this.gear += 1;
            this.shiftCooldown = 0.22;
          } else if (this.gear > 1 && curFwdSpd < gearMaxSpeeds[this.gear - 2] * topSpeedScale * 0.72) {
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
        brakeFront = brakeFrontBase * tune.brakeForceScale * params.brake;
        brakeRear = brakeRearBase * tune.brakeForceScale * params.brake;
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
          gearScale *
          limiter *
          params.throttle;
      }
    }

    if (params.handbrake) {
      brakeRear = Math.max(brakeRear, this.baseHandbrake * tune.handbrakePowerScale);
    }

    // Cornering Brake Control (EBD/ABS)
    const absSlipDegNow = Math.abs((slipAngleRadNow * 180) / Math.PI);
    const cbcScale =
      !params.handbrake && absSpd > 6.0 && absSlipDegNow > 2.5
        ? clamp(1.0 - (absSlipDegNow - 2.5) / 14.0, 0.35, 1.0)
        : 1.0;

    // Cannon-es RaycastVehicle with axleLocal (-1,0,0) & indexForwardAxis=2 uses negative engineForce for forward
    this.vehicle.applyEngineForce(-engineForce * activeFrontSplit * 0.5, 0);
    this.vehicle.applyEngineForce(-engineForce * activeFrontSplit * 0.5, 1);
    this.vehicle.applyEngineForce(-engineForce * (1 - activeFrontSplit) * 0.5, 2);
    this.vehicle.applyEngineForce(-engineForce * (1 - activeFrontSplit) * 0.5, 3);

    this.vehicle.setBrake(brakeFront * 0.5, 0);
    this.vehicle.setBrake(brakeFront * 0.5, 1);
    this.vehicle.setBrake((params.handbrake ? brakeRear : brakeRear * cbcScale) * 0.5, 2);
    this.vehicle.setBrake((params.handbrake ? brakeRear : brakeRear * cbcScale) * 0.5, 3);

    // 6. Aero drag, downforce, physical Anti-Roll Bars (ARB) & body-frame ESC restoring torque
    this.carBody.force.setZero();
    this.carBody.torque.setZero();
    if (vSq > 1.0) {
      const dragScale = (1.0 - clamp(params.draftFactor, 0, 0.6) * 0.35) * aeroDragScale;
      const aeroDrag = 0.38 * vSq * dragScale;
      const downforce = (this.isOffroad ? 0.9 : 1.85) * vSq * downforceScale;
      const dirSign = curFwdSpd >= 0 ? -1 : 1;
      this.tmpForce.set(bodySinY * aeroDrag * dirSign, -downforce, bodyCosY * aeroDrag * dirSign);
      this.carBody.applyForce(this.tmpForce);
    }

    // Physical front & rear Anti-Roll Bars applying equal-and-opposite vertical forces at wheel mounts
    const applyArb = (idxL: number, idxR: number, scale: number) => {
      if (scale <= 0.01) return;
      const wL = this.vehicle.wheelInfos[idxL];
      const wR = this.vehicle.wheelInfos[idxR];
      if (!wL.isInContact || !wR.isInContact) return;
      const diff = wL.suspensionLength - wR.suspensionLength;
      if (Math.abs(diff) < 0.002) return;
      const arbF = clamp(diff * this.spec.mass * 14.0 * scale, -this.spec.mass * 8.0, this.spec.mass * 8.0);
      this.tmpForce.set(0, arbF, 0);
      this.carBody.quaternion.vmult(wL.chassisConnectionPointLocal, this.tmpRelPt);
      this.carBody.applyForce(this.tmpForce, this.tmpRelPt);
      this.tmpForce.set(0, -arbF, 0);
      this.carBody.quaternion.vmult(wR.chassisConnectionPointLocal, this.tmpRelPt);
      this.carBody.applyForce(this.tmpForce, this.tmpRelPt);
    };
    applyArb(0, 1, arbFrontScale);
    applyArb(2, 3, arbRearScale);

    if (!params.handbrake && absSpd > 6.5) {
      const brakingBoost = params.brake > 0.25 ? 1.35 : 1.0;
      const escGain =
        (isDrift ? 0.72 : isSport ? 1.0 : 1.08) *
        brakingBoost *
        clamp(tune.stabilityControl, 0.0, 1.5);
      const desiredYaw = clamp((curFwdSpd * Math.tan(steerAngle)) / this.spec.wheelbase, -1.55, 1.55);
      const excessYaw = curAv.y - desiredYaw;
      let torqY = 0;
      if (Math.abs(excessYaw) > 0.08) {
        torqY -= excessYaw * this.spec.mass * 6.5 * escGain;
      }
      const slipDeg = Math.abs((slipAngleRadNow * 180) / Math.PI);
      const maxDriftScale = clamp(tune.maxDriftAngleScale, 0.6, 1.8);
      const slipStartDeg = (isDrift ? 13.0 : 4.5) * maxDriftScale;
      if (slipDeg > slipStartDeg) {
        torqY +=
          Math.sign(slipAngleRadNow) *
          clamp((slipDeg - slipStartDeg) / 9.0, 0, 1.8) *
          this.spec.mass *
          (isDrift ? 9.5 : 10.5) *
          escGain;
      }
      if (Math.abs(torqY) > 1.0) {
        this.tmpTorque.set(0, torqY, 0);
        this.carBody.applyTorque(this.tmpTorque);
      }
    }

    // 7. Step isolated Cannon-es physics world
    const maxSubSteps = dt > 0.022 ? 4 : 2;
    this.world.step(1 / 60, dt, maxSubSteps);

    // 8. Read back Cannon-es state completely independently
    const postPos = this.carBody.position;
    const postRot = this.carBody.quaternion;
    const postLv = this.carBody.velocity;
    const postAv = this.carBody.angularVelocity;

    const qx = postRot.x;
    const qy = postRot.y;
    const qz = postRot.z;
    const qw = postRot.w;
    const bfX = 2 * (qx * qz + qw * qy);
    const bfY = 2 * (qy * qz - qw * qx);
    const bfZ = 1 - 2 * (qx * qx + qy * qy);
    const blY = 2 * (qx * qy + qw * qz);

    const cannonYaw = Math.atan2(bfX, bfZ);
    const sinCY = Math.sin(cannonYaw);
    const cosCY = Math.cos(cannonYaw);
    const rawSpeed = postLv.x * sinCY + postLv.z * cosCY;
    const rawLatVel = postLv.x * cosCY - postLv.z * sinCY;
    const speed = clamp(rawSpeed, -params.maxReverseSpeedMps, params.speedLimitMps);
    const latVel = clamp(rawLatVel, -38, 38);
    const yawRate = clamp(postAv.y, -4.0, 4.0);

    const longAccel = (speed - this.lastSpeed) / dt;
    const latAccel = (latVel - this.lastLatVel) / dt;
    this.lastSpeed = speed;
    this.lastLatVel = latVel;
    this.lastLongAccel = clamp(longAccel, -35, 35);

    const gIdx = clamp(Math.abs(this.gear) - 1, 0, numGears - 1);
    const gMax = this.gear === -1 ? Math.max(10, params.maxReverseSpeedMps) : (gearMaxSpeeds[gIdx] ?? topSpeedLimit) * topSpeedScale;
    const rpmRatio =
      this.gear === 0 || params.revBlip
        ? params.revBlip ? 0.85 : clamp(params.throttle * 0.78, 0, 0.9)
        : clamp(0.14 + 0.86 * (Math.abs(speed) / Math.max(1, gMax)) + params.throttle * 0.05, 0.14, 1.0);
    const targetRpm = 840 + rpmRatio * 5900;
    this.rpm = damp(this.rpm, targetRpm, 12.0, dt);

    let travelSum = 0;
    let maxSkidDrop = 0;
    let brakeLockSum = 0;
    for (let i = 0; i < 4; i++) {
      this.vehicle.updateWheelTransform(i);
      const wi = this.vehicle.wheelInfos[i];
      const hasContact = wi.isInContact || wi.suspensionForce > 0.01;
      const sLen = hasContact ? wi.suspensionLength : curRestLen;
      const travel = clamp(curEqLen - sLen, -0.22, 0.26);
      const omega = speed / Math.max(0.18, this.wheelRadii[i]);
      const skidInfo = hasContact ? clamp(1 - wi.skidInfo, 0, 1) : 0;

      this.wheelOmegaOut[i] = Number.isFinite(omega) ? omega : 0;
      this.wheelTravelOut[i] = Number.isFinite(travel) ? travel : 0;
      this.wheelContactOut[i] = hasContact;
      travelSum += this.wheelTravelOut[i];
      if (skidInfo > maxSkidDrop) maxSkidDrop = skidInfo;
      if (params.brake > 0.45 && Math.abs(speed) > 4.0) brakeLockSum += 0.22;
    }

    const expectedBodyY = params.avgGroundY + this.wheelRadiusAvg + curEqLen - this.wheelAttachY;
    const heaveOffset = clamp(postPos.y - expectedBodyY, -0.22, 0.26);
    const relPitch = Math.asin(clamp(-bfY, -0.35, 0.35)) - Math.asin(clamp(-fy, -0.35, 0.35));
    const relRoll = Math.asin(clamp(blY, -0.35, 0.35)) - Math.asin(clamp(ly, -0.35, 0.35));
    const slipRadAbs = Math.abs(Math.atan2(latVel, Math.max(1.5, Math.abs(speed))));
    const normSlip = clamp(slipRadAbs / 0.45, 0, 1);

    const res = this.result;
    res.speed = speed;
    res.latVel = latVel;
    res.yawRate = yawRate;
    res.longAccel = this.lastLongAccel;
    res.latAccel = clamp(latAccel, -35, 35);
    res.rpm = this.rpm;
    res.gear = this.gear;
    res.pitchRad = clamp(relPitch, -0.14, 0.14);
    res.rollRad = clamp(relRoll, -0.16, 0.16);
    res.heaveOffset = heaveOffset + travelSum * 0.02 + (curRestLen - this.wheelRestLen) * 0.85;
    res.wheelspinSlip = clamp(
      params.throttle > 0.3 && Math.abs(speed) < 14
        ? 0.28 * params.throttle * clamp(tune.launchWheelspinScale, 0, 1.6)
        : 0,
      0,
      1,
    );
    res.slipRatio = clamp(Math.max(res.wheelspinSlip, maxSkidDrop), 0, 1);
    res.slipAngleFront = clamp(normSlip * 0.6, 0, 1);
    res.slipAngleRear = clamp(normSlip * (isDrift ? 1.1 : 0.85), 0, 1);
    res.brakeLock = clamp(brakeLockSum, 0, 1);
    return res;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.vehicle.removeFromWorld(this.world);
      this.world.removeBody(this.floorBody);
    } catch {
      // Ignore teardown errors during hot reload / rapid car switches
    }
  }
}
