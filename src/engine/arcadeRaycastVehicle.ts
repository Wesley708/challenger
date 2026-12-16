/**
 * Arcade Raycast Vehicle Physics adapted from RaggarDK/ArcadeRaycastVehicle
 * (https://github.com/RaggarDK/ArcadeRaycastVehicle) for Babylon.js + Havok
 * right-handed coordinates (+X Left, +Y Up, +Z Forward) and analytical
 * multi-surface track heightfields.
 */

import { Vector3 } from '@babylonjs/core';

export type ArcadeDrivetrain = 'fwd' | 'rwd' | 'awd';

export interface ArcadeWheelOptions {
  positionLocal: Vector3;
  suspensionAxisLocal?: Vector3;
  axleAxisLocal?: Vector3;
  forwardAxisLocal?: Vector3;
  suspensionRestLength?: number;
  suspensionForce?: number;
  suspensionDamping?: number;
  sideForce?: number;
  sideForcePositionRatio?: number;
  radius?: number;
  rotationMultiplier?: number;
  isFront: boolean;
}

export interface AntiRollAxle {
  wheelA: number;
  wheelB: number;
  force: number;
}

export interface ArcadeVehicleConfig {
  drivetrain: ArcadeDrivetrain;
  frontWeight: number;
  centerHeight: number;
  suspensionRestLength: number;
  suspensionForce: number;
  suspensionDamping: number;
  frontAntiRollForce: number;
  rearAntiRollForce: number;
  frontSideGrip: number;
  rearSideGrip: number;
  frontArea: number;
  dragCoefficient: number;
  frontDownforceCoeff: number;
  rearDownforceCoeff: number;
}

export interface ArcadeWheelStepInput {
  steerAngleRad: number;
  groundY: number;
  offRoadBlend: number;
}

export interface ArcadeStepInput {
  dt: number;
  mass: number;
  yawInertia: number;
  wheelbase: number;
  frontHalfTrack: number;
  rearHalfTrack: number;
  engineAccelMps2: number;
  brakeDecelMps2: number;
  handbrake: boolean;
  isDriftMode: boolean;
  isSportMode: boolean;
  isNpc: boolean;
  peakLatAccelMps2: number;
  offRoadRetention: number;
  offRoadGripScale: number;
  suspensionStiffnessScale: number;
  weightTransferScale: number;
  driftSlideScale: number;
  handbrakePowerScale: number;
  stabilityControl: number;
  maxDriftAngleRad: number;
  speedLimitMps: number;
  maxReverseSpeedMps: number;
  draftFactor: number;
  wheels: readonly [
    ArcadeWheelStepInput,
    ArcadeWheelStepInput,
    ArcadeWheelStepInput,
    ArcadeWheelStepInput,
  ];
}

export interface ArcadeStepOutput {
  speed: number;
  latVel: number;
  yawRate: number;
  heaveOffset: number;
  pitchRad: number;
  rollRad: number;
  longAccel: number;
  latAccel: number;
  slipRatio: number;
  wheelspinSlip: number;
  wheelOmega: [number, number, number, number];
  wheelTravelM: [number, number, number, number];
}

const SUBSTEP_SEC = 1 / 120;
const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;

export function clampNumber(num: number, a: number, b: number): number {
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  return num < min ? min : num > max ? max : num;
}

export function lerp(x: number, y: number, a: number): number {
  return x * (1 - a) + y * a;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clampNumber((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Evaluates RaggarDK accelerationCurve (0..100% progression) */
export function evaluateAccelerationCurve(progressPct: number): number {
  const p = clampNumber(progressPct, 0, 100) / 100;
  // Punchy low-end bite (1.16), smooth mid-range pull (1.06), gentle high-speed taper (0.86)
  if (p < 0.35) {
    return 1.10 + 0.08 * Math.sin((p / 0.35) * Math.PI * 0.5);
  }
  if (p < 0.78) {
    return 1.18 - 0.14 * ((p - 0.35) / 0.43);
  }
  return 1.04 - 0.18 * ((p - 0.78) / 0.22);
}

/** Evaluates RaggarDK skidCurve (0..1 normalized slip/speed -> grip reduction factor) */
export function evaluateSkidCurve(slipNorm: number): number {
  const s = clampNumber(slipNorm, 0, 1);
  return 1.0 - 0.28 * (s * s * (3 - 2 * s));
}

export function getBodyVelocityAtPoint(
  linearSpeedFwd: number,
  linearVelLeft: number,
  yawRate: number,
  localPos: Vector3,
  outLeftFwd: { x: number; z: number },
): void {
  // Local frame (+X left, +Y up, +Z forward): omega x r = (yawRate * z, 0, -yawRate * x)
  outLeftFwd.x = linearVelLeft + yawRate * localPos.z;
  outLeftFwd.z = linearSpeedFwd - yawRate * localPos.x;
}

export class ArcadeRaycastWheel {
  public readonly positionLocal: Vector3;
  public readonly positionWorld: Vector3;
  public readonly suspensionAxisLocal: Vector3;
  public readonly suspensionAxisWorld: Vector3;
  public readonly axleAxisLocal: Vector3;
  public readonly forwardAxisLocal: Vector3;
  public readonly isFront: boolean;

  public sideForce: number;
  public sideForcePositionRatio: number;
  public radius: number;
  public suspensionRestLength: number;
  public prevSuspensionLength: number;
  public suspensionLength: number;
  public suspensionForce: number;
  public suspensionDamping: number;
  public rotationMultiplier: number;

  public hitDistance = 0;
  public readonly hitNormal = new Vector3(0, 1, 0);
  public readonly hitPoint = new Vector3();
  public inContact = true;

  public steering = 0;
  public rotation = 0;
  public force = 0;
  public brakeForce = 0;
  public locked = false;
  public angularVelocity = 0;
  public normalLoad = 0;
  public skidAmount = 0;
  public wheelspinAmount = 0;

  constructor(options: ArcadeWheelOptions) {
    this.positionLocal = options.positionLocal.clone();
    this.positionWorld = options.positionLocal.clone();
    this.suspensionAxisLocal = (options.suspensionAxisLocal ?? new Vector3(0, -1, 0)).clone();
    this.suspensionAxisWorld = this.suspensionAxisLocal.clone();
    this.axleAxisLocal = (options.axleAxisLocal ?? new Vector3(1, 0, 0)).clone();
    this.forwardAxisLocal = (options.forwardAxisLocal ?? new Vector3(0, 0, 1)).clone();
    this.isFront = options.isFront;

    this.sideForce = options.sideForce ?? 40;
    this.sideForcePositionRatio = options.sideForcePositionRatio ?? 0.1;
    this.radius = options.radius ?? 0.35;
    this.suspensionRestLength = options.suspensionRestLength ?? 0.45;
    this.prevSuspensionLength = this.suspensionRestLength * 0.5;
    this.suspensionLength = this.suspensionRestLength * 0.5;
    this.suspensionForce = options.suspensionForce ?? 18000;
    this.suspensionDamping = options.suspensionDamping ?? 0.16;
    this.rotationMultiplier = options.rotationMultiplier ?? 1.0;
  }
}

export class ArcadeRaycastVehicle {
  public readonly config: ArcadeVehicleConfig;
  public readonly wheels: ArcadeRaycastWheel[] = [];
  public readonly antiRollAxles: AntiRollAxle[] = [];

  public numberOfFramesToPredict = 60;
  public predictionRatio = 0.8;
  public nWheelsOnGround = 4;

  public speed = 0; // m/s (+Z forward)
  public latVel = 0; // m/s (+X left)
  public yawRate = 0; // rad/s (>0 left)

  public heavePos = 0;
  public heaveVel = 0;
  public pitchRad = 0; // + = nose down in Babylon
  public pitchVel = 0;
  public rollRad = 0; // + = dip right / lift left in Babylon
  public rollVel = 0;

  public longAccel = 0;
  public latAccel = 0;
  private skidSmooth = 0;
  private wheelspinSmooth = 0;
  private readonly patchVel = { x: 0, z: 0 };

  constructor(config: ArcadeVehicleConfig) {
    this.config = config;
  }

  public addWheel(wheel: ArcadeRaycastWheel): void {
    this.wheels.push(wheel);
  }

  public addAntiRollAxle(axle: AntiRollAxle): void {
    this.antiRollAxles.push(axle);
  }

  public reset(): void {
    this.speed = 0;
    this.latVel = 0;
    this.yawRate = 0;
    this.heavePos = 0;
    this.heaveVel = 0;
    this.pitchRad = 0;
    this.pitchVel = 0;
    this.rollRad = 0;
    this.rollVel = 0;
    this.longAccel = 0;
    this.latAccel = 0;
    this.skidSmooth = 0;
    this.wheelspinSmooth = 0;
    for (const w of this.wheels) {
      w.prevSuspensionLength = w.suspensionRestLength * 0.5;
      w.suspensionLength = w.suspensionRestLength * 0.5;
      w.hitDistance = w.suspensionRestLength * 0.5;
      w.inContact = true;
      w.steering = 0;
      w.rotation = 0;
      w.force = 0;
      w.brakeForce = 0;
      w.locked = false;
      w.angularVelocity = 0;
      w.skidAmount = 0;
      w.wheelspinAmount = 0;
    }
  }

  public syncExternalVelocities(speed: number, latVel: number, yawRate: number): void {
    this.speed = speed;
    this.latVel = latVel;
    this.yawRate = yawRate;
  }

  private updateWheelRaycast(
    wheel: ArcadeRaycastWheel,
    wheelGroundY: number,
    planeY: number,
  ): void {
    const rest = wheel.suspensionRestLength;
    const roadBump = clampNumber(wheelGroundY - planeY, -0.11, 0.13);
    const bodyCornerY =
      this.heavePos -
      this.pitchRad * wheel.positionLocal.z +
      this.rollRad * wheel.positionLocal.x;
    const staticRideDeflection = rest * 0.5;
    const hitDist = clampNumber(staticRideDeflection - (roadBump - bodyCornerY), 0, rest + 0.08);
    wheel.hitDistance = Math.min(hitDist, rest);
    wheel.inContact = hitDist <= rest + 0.04;
    if (wheel.inContact) {
      this.nWheelsOnGround++;
    }
  }

  private updateWheelSuspension(wheel: ArcadeRaycastWheel, dt: number): number {
    if (!wheel.inContact) {
      wheel.prevSuspensionLength = wheel.suspensionLength;
      wheel.hitDistance = wheel.suspensionRestLength;
      return 0;
    }

    wheel.suspensionLength = clampNumber(
      wheel.suspensionRestLength - wheel.hitDistance,
      0,
      wheel.suspensionRestLength,
    );
    const compressionRatio = wheel.suspensionLength / Math.max(0.05, wheel.suspensionRestLength);
    // Relative around mid-stroke static equilibrium (0.5) so flat steady-state stays at 0 heave
    const deflection = compressionRatio - 0.5;
    const compressionForce = wheel.suspensionForce * deflection;

    const rate = (wheel.suspensionLength - wheel.prevSuspensionLength) / Math.max(1e-4, dt);
    wheel.prevSuspensionLength = wheel.suspensionLength;
    const dampingForce = rate * wheel.suspensionForce * wheel.suspensionDamping;
    return compressionForce + dampingForce;
  }

  public step(input: ArcadeStepInput): ArcadeStepOutput {
    const totalDt = clampNumber(input.dt, 1e-4, 0.05);
    const subCount = Math.max(1, Math.ceil(totalDt / SUBSTEP_SEC));
    const h = totalDt / subCount;
    const invMass = 1 / input.mass;
    const invYawI = 1 / input.yawInertia;
    const avgTrack = input.frontHalfTrack + input.rearHalfTrack;

    const stiffScale = clampNumber(input.suspensionStiffnessScale, 0.45, 2.0);
    const pitchI = input.mass * input.wheelbase * input.wheelbase * 0.25;
    const rollI = input.mass * avgTrack * avgTrack * 0.30;
    const cgHeight = this.config.centerHeight * clampNumber(input.weightTransferScale, 0.4, 1.7);

    // Precompute road base plane across 4 wheel footprints
    const meanGroundY =
      (input.wheels[0].groundY +
        input.wheels[1].groundY +
        input.wheels[2].groundY +
        input.wheels[3].groundY) *
      0.25;
    const slopePitch =
      -((input.wheels[0].groundY + input.wheels[1].groundY) * 0.5 -
        (input.wheels[2].groundY + input.wheels[3].groundY) * 0.5) /
      Math.max(1.0, input.wheelbase);
    const slopeRoll =
      ((input.wheels[0].groundY + input.wheels[2].groundY) * 0.5 -
        (input.wheels[1].groundY + input.wheels[3].groundY) * 0.5) /
      Math.max(1.0, avgTrack);

    // Drivetrain shares
    const fwdShare = this.config.drivetrain === 'fwd' ? 0.5 : this.config.drivetrain === 'awd' ? 0.25 : 0;
    const rwdShare = this.config.drivetrain === 'rwd' ? 0.5 : this.config.drivetrain === 'awd' ? 0.25 : 0;

    // Speed progression factor from RaggarDK accelerationCurve
    const speedProgPct = (Math.abs(this.speed) / Math.max(10, input.speedLimitMps)) * 100;
    const curveAccelGain = evaluateAccelerationCurve(speedProgPct);

    let peakSkidFrame = 0;
    let peakSpinFrame = 0;

    for (let stepIdx = 0; stepIdx < subCount; stepIdx++) {
      this.nWheelsOnGround = 0;
      const prevSpeed = this.speed;
      const absSpeed = Math.abs(this.speed);

      // 1. Dynamic load transfer + aero drag/downforce (RaggarDK weight + aero)
      const qDown = 0.5 * AIR_DENSITY * this.config.frontArea * Math.max(0, this.speed) ** 2;
      const aeroDragN =
        qDown * this.config.dragCoefficient * (1 - input.draftFactor * 0.34) * Math.sign(this.speed || 1);
      const aeroFrontN = qDown * this.config.frontDownforceCoeff;
      const aeroRearN = qDown * this.config.rearDownforceCoeff;

      const staticWeight = input.mass * GRAVITY;
      const longTransferN = clampNumber(
        (input.mass * this.longAccel * cgHeight) / Math.max(1.2, input.wheelbase),
        -staticWeight * 0.28,
        staticWeight * 0.28,
      );
      const frontWeightClamped = clampNumber(this.config.frontWeight, 0.25, 0.75);
      const frontBaseLoad = clampNumber(
        staticWeight * frontWeightClamped - longTransferN + aeroFrontN,
        staticWeight * 0.16,
        staticWeight * 0.84 + aeroFrontN + aeroRearN,
      );
      const rearBaseLoad = clampNumber(
        staticWeight * (1 - frontWeightClamped) + longTransferN + aeroRearN,
        staticWeight * 0.16,
        staticWeight * 0.84 + aeroFrontN + aeroRearN,
      );
      const latTransferTotalN = (input.mass * this.latAccel * cgHeight) / Math.max(1.0, avgTrack);

      // 2. Raycast ground contact + Spring/Damper + AntiRoll Axles
      let totalVertSpringF = 0;
      let totalPitchMoment = 0;
      let totalRollMoment = 0;
      const springForces = [0, 0, 0, 0];

      for (let i = 0; i < 4; i++) {
        const w = this.wheels[i];
        const wIn = input.wheels[i];
        w.steering = wIn.steerAngleRad;
        w.suspensionForce = this.config.suspensionForce * stiffScale;
        w.suspensionDamping = this.config.suspensionDamping * Math.sqrt(stiffScale);
        w.suspensionRestLength = this.config.suspensionRestLength;

        const planeY = meanGroundY - slopePitch * w.positionLocal.z + slopeRoll * w.positionLocal.x;
        this.updateWheelRaycast(w, wIn.groundY, planeY);
        const fSpring = this.updateWheelSuspension(w, h);
        springForces[i] = fSpring;

        totalVertSpringF += fSpring;
        totalPitchMoment += -w.positionLocal.z * fSpring;
        totalRollMoment += w.positionLocal.x * fSpring;
      }

      // Distribute axle loads with strict left+right conservation (prevents phantom extra grip/4G spikes)
      const arbDeltas = [0, 0];
      for (let a = 0; a < this.antiRollAxles.length; a++) {
        const axle = this.antiRollAxles[a];
        const wheelA = this.wheels[axle.wheelA];
        const wheelB = this.wheels[axle.wheelB];
        if (!wheelA || !wheelB) continue;
        if (!wheelA.inContact && !wheelB.inContact) continue;
        const maxRest = (wheelA.suspensionRestLength + wheelB.suspensionRestLength) * 0.5;
        const diff = wheelA.suspensionLength - wheelB.suspensionLength;
        const compRatio = clampNumber(diff / Math.max(0.05, maxRest), -1, 1);
        const baseArb = a === 0 ? this.config.frontAntiRollForce : this.config.rearAntiRollForce;
        const arbForce = baseArb * stiffScale * compRatio;
        arbDeltas[a] = arbForce;
        totalRollMoment -= (wheelA.positionLocal.x - wheelB.positionLocal.x) * arbForce * 0.45;
      }

      const distributeAxleLoads = (idxL: number, idxR: number, axleLoad: number, rollShare: number, arbForce: number) => {
        const halfLoad = axleLoad * 0.5;
        const bumpTransfer = clampNumber((springForces[idxR] - springForces[idxL]) * 0.12, -halfLoad * 0.2, halfLoad * 0.2);
        const rawTransfer = latTransferTotalN * rollShare - arbForce * 0.14 + bumpTransfer;
        const clampedTransfer = clampNumber(rawTransfer, -halfLoad * 0.82, halfLoad * 0.82);
        this.wheels[idxL].normalLoad = halfLoad - clampedTransfer;
        this.wheels[idxR].normalLoad = halfLoad + clampedTransfer;
      };
      const frontArbBias =
        this.config.frontAntiRollForce /
        Math.max(1, this.config.frontAntiRollForce + this.config.rearAntiRollForce);
      const frontRollShare = lerp(frontWeightClamped, frontArbBias, 0.35);
      distributeAxleLoads(0, 1, frontBaseLoad, frontRollShare, arbDeltas[0]);
      distributeAxleLoads(2, 3, rearBaseLoad, 1 - frontRollShare, arbDeltas[1]);

      // 3. Apply Longitudinal Wheel Force + Arcade Lateral SideForce at All 4 Wheels
      const offRoadPenaltyFactor = 1 - clampNumber(input.offRoadRetention, 0, 0.9);
      const totalDriveForceN = input.engineAccelMps2 * input.mass * curveAccelGain;
      const totalBrakeForceN = input.brakeDecelMps2 * input.mass;

      // Active slip estimate for RaggarDK skidCurve (softens lateral bite smoothly when sliding)
      const currentSlipAngle = absSpeed > 1.8 ? Math.atan2(-this.latVel, absSpeed) : 0;
      const skidNorm = clampNumber(
        (Math.abs(currentSlipAngle) / (26 * (Math.PI / 180))) *
          (input.isDriftMode ? 1.15 : input.isSportMode ? 0.72 : 0.42) *
          clampNumber(input.driftSlideScale / 0.6, 0.5, 1.8),
        0,
        1,
      );
      const skidGripMult = evaluateSkidCurve(skidNorm);

      let sumFxLocal = 0;
      let sumFzLocal = -(absSpeed > 0.2 ? aeroDragN : 0);
      let sumYawTorque = 0;
      let maxSkid = 0;
      let maxSpin = 0;

      // Braking deceleration vs acceleration resistance
      const brakeSign = this.speed >= 0 ? -1 : 1;

      const frontZ = (this.wheels[0].positionLocal.z + this.wheels[1].positionLocal.z) * 0.5;
      const rearZ = (this.wheels[2].positionLocal.z + this.wheels[3].positionLocal.z) * 0.5;
      const comZ = rearZ + frontWeightClamped * (frontZ - rearZ);

      for (let i = 0; i < 4; i++) {
        const w = this.wheels[i];
        const wIn = input.wheels[i];
        const offRoadDrop =
          (wIn.offRoadBlend * 0.22 * offRoadPenaltyFactor) / Math.max(0.45, input.offRoadGripScale);
        const surfaceMuFactor = clampNumber(1 - offRoadDrop, 0.58 + 0.34 * input.offRoadRetention, 1.0);

        const sinA = Math.sin(w.steering);
        const cosA = Math.cos(w.steering);

        // Longitudinal wheel force allocation
        const share = w.isFront ? fwdShare : rwdShare;
        let driveN = totalDriveForceN * share;
        if (input.handbrake && !w.isFront) {
          driveN = 0;
        }
        const brakeBias = w.isFront ? 0.63 : 0.37;
        const serviceBrakeN = totalBrakeForceN * brakeBias * 0.5 * brakeSign;
        const hbBrakeN =
          input.handbrake && !w.isFront
            ? 4200 * input.handbrakePowerScale * (absSpeed > 0.35 ? brakeSign : 0)
            : 0;
        const rollingDragN =
          (0.011 + wIn.offRoadBlend * 0.022 * offRoadPenaltyFactor) *
          w.normalLoad *
          (absSpeed > 0.2 ? brakeSign : 0);

        let wheelLongN = driveN + serviceBrakeN + hbBrakeN + rollingDragN;
        const longCapN = (input.peakLatAccelMps2 / GRAVITY) * 1.18 * surfaceMuFactor * w.normalLoad;
        const rawDemandN = Math.abs(wheelLongN);
        wheelLongN = clampNumber(wheelLongN, -longCapN, longCapN);
        w.force = wheelLongN;
        w.locked = input.handbrake && !w.isFront;

        // Lateral patch velocity relative to true CoM: lever arm relZ = z - comZ
        const relZ = w.positionLocal.z - comZ;
        this.patchVel.x = this.latVel + this.yawRate * relZ;
        this.patchVel.z = this.speed - this.yawRate * w.positionLocal.x;
        const steeringVel = this.patchVel.x * cosA - this.patchVel.z * sinA;
        const desiredVelChange = -steeringVel;
        const desiredAccel = desiredVelChange / h;

        // Axle grip scaling: base RaggarDK sideForce impulse capped by balanced tire friction circle
        const baseGripMult = w.isFront ? this.config.frontSideGrip : this.config.rearSideGrip;
        const driftRearMul =
          !w.isFront && input.isDriftMode
            ? clampNumber(0.76 - 0.14 * (input.driftSlideScale - 0.6), 0.54, 0.88)
            : !w.isFront && input.isSportMode
              ? 0.96
              : 1.0;
        const hbRearMul =
          input.handbrake && !w.isFront
            ? clampNumber(0.32 - 0.12 * (input.handbrakePowerScale - 0.8), 0.14, 0.48)
            : 1.0;
        const skidBlendWeight = w.isFront
          ? input.isDriftMode
            ? 0.32
            : 0.45
          : input.isDriftMode
            ? 0.95
            : input.isSportMode
              ? 0.45
              : 0.25;
        const wheelSkidMul = lerp(1.0, skidGripMult, skidBlendWeight);

        // Power-on oversteer on RWD / mild understeer on FWD at high throttle
        const throttleLoadShift =
          !w.isFront && this.config.drivetrain === 'rwd' && totalDriveForceN > input.mass * 4.5 && absSpeed < 34
            ? clampNumber(1.0 - (input.isDriftMode ? 0.24 : input.isSportMode ? 0.10 : 0.03) * input.driftSlideScale, 0.68, 1.0)
            : w.isFront && this.config.drivetrain === 'fwd' && totalDriveForceN > input.mass * 5.0
              ? 0.91
              : 1.0;

        // Corner effective lateral inertia (~0.25 * mass) with 0.36 substep stiffness (43 Hz responsive arcade-sim bite)
        const sideStiff = 0.25 * input.mass * 0.36 * baseGripMult * driftRearMul * hbRearMul * wheelSkidMul;
        const rawSideN = sideStiff * desiredAccel;
        const latCapN =
          (input.peakLatAccelMps2 / GRAVITY) *
          surfaceMuFactor *
          w.normalLoad *
          baseGripMult *
          driftRearMul *
          hbRearMul *
          wheelSkidMul *
          throttleLoadShift;
        const clampedSideN = w.inContact ? clampNumber(rawSideN, -latCapN, latCapN) : 0;

        // Project wheel forces into chassis frame:
        // forwardAxisWorld = (sinA, cosA), leftAxisWorld = (cosA, -sinA)
        const fxCar = wheelLongN * sinA + clampedSideN * cosA;
        const fzCar = wheelLongN * cosA - clampedSideN * sinA;

        sumFxLocal += fxCar;
        sumFzLocal += fzCar;
        sumYawTorque += relZ * fxCar - w.positionLocal.x * fzCar;

        // Wheel spin telemetry & angular velocity
        const freeRollOmega = this.speed / Math.max(0.2, w.radius);
        const wheelSpinExcess =
          share > 0 && totalDriveForceN > 50 && rawDemandN > longCapN * 0.72
            ? clampNumber((rawDemandN - longCapN * 0.72) / (longCapN * 0.55), 0, 1.2)
            : 0;
        w.wheelspinAmount = wheelSpinExcess;
        w.angularVelocity = w.locked
          ? 0
          : totalBrakeForceN > input.mass * 8 && absSpeed > 2.0
            ? freeRollOmega * 0.55
            : freeRollOmega * (1 + wheelSpinExcess * 0.45);
        w.rotation = (w.rotation + w.angularVelocity * h * w.rotationMultiplier) % (Math.PI * 2);

        const latUtil = Math.abs(rawSideN) / Math.max(100, latCapN);
        w.skidAmount = w.locked && absSpeed > 3.0 ? 0.9 : clampNumber((latUtil - 0.78) / 0.35, 0, 1);
        maxSkid = Math.max(maxSkid, w.skidAmount);
        maxSpin = Math.max(maxSpin, clampNumber(wheelSpinExcess, 0, 1));
      }

      // Coast engine drag when off throttle and off brake
      if (Math.abs(input.engineAccelMps2) < 0.05 && input.brakeDecelMps2 < 0.05 && !input.handbrake && absSpeed > 0.25) {
        sumFzLocal += -Math.sign(this.speed) * 0.55 * input.mass;
      }

      // 4. Integrate Rigid-Body Planar Velocities (with Coriolis coupling + Arcade Stability Guard)
      const axLocal = sumFxLocal * invMass;
      const azLocal = sumFzLocal * invMass;
      const yawAccel = sumYawTorque * invYawI;

      const nextSpeed = prevSpeed + (azLocal + this.latVel * this.yawRate) * h;
      let nextLat = this.latVel + (axLocal - prevSpeed * this.yawRate) * h;
      let nextYawRate = this.yawRate + yawAccel * h;

      // Natural self-aligning caster torque + smooth ESC stability envelope (no reverse-whip overshoot)
      const nextAbs = Math.hypot(nextSpeed, nextLat);
      if (nextAbs > 3.5) {
        const slipRad = Math.atan2(-nextLat, Math.max(1.5, Math.abs(nextSpeed)));
        const absSlip = Math.abs(slipRad);
        const stab = input.isNpc ? 1.35 : clampNumber(input.stabilityControl, 0, 1.5);
        const guardStart = input.maxDriftAngleRad * 0.70;
        if (absSlip > guardStart && stab > 0.01) {
          const blend = smoothstep(guardStart, input.maxDriftAngleRad * 1.35, absSlip);
          const intoSpin = Math.sign(slipRad) * nextYawRate > 0;
          if (intoSpin) {
            nextYawRate *= Math.exp(-blend * 4.5 * Math.min(1.3, stab) * h);
            nextLat *= 1 - clampNumber(blend * 0.4 * Math.min(1.2, stab) * h, 0, 0.04);
          }
        }
      }

      this.speed = clampNumber(nextSpeed, -input.maxReverseSpeedMps, input.speedLimitMps);
      this.latVel = clampNumber(
        nextLat,
        -Math.max(4.0, Math.abs(this.speed) * 0.85),
        Math.max(4.0, Math.abs(this.speed) * 0.85),
      );
      this.yawRate = clampNumber(nextYawRate, -4.5, 4.5);

      this.longAccel = clampNumber((this.speed - prevSpeed) / h, -24, 24);
      this.latAccel = clampNumber(axLocal, -input.peakLatAccelMps2 * 1.15, input.peakLatAccelMps2 * 1.15);

      // 5. Update Dynamic Sprung Chassis Heave / Pitch / Roll
      const heaveAccel = totalVertSpringF * invMass;
      this.heaveVel += heaveAccel * h;
      this.heavePos = clampNumber(this.heavePos + this.heaveVel * h, -0.09, 0.11);

      const pitchDriveTorque = -input.mass * this.longAccel * cgHeight * 0.28;
      const pitchAccel = (totalPitchMoment + pitchDriveTorque) / pitchI;
      this.pitchVel += pitchAccel * h;
      this.pitchRad = clampNumber(this.pitchRad + this.pitchVel * h, -0.075, 0.075);

      const rollDriveTorque = input.mass * this.latAccel * cgHeight * 0.28;
      const rollAccel =
        (totalRollMoment +
          rollDriveTorque -
          (this.config.frontAntiRollForce + this.config.rearAntiRollForce) * 0.18 * this.rollRad) /
        rollI;
      this.rollVel += rollAccel * h;
      this.rollRad = clampNumber(this.rollRad + this.rollVel * h, -0.07, 0.07);

      // Standstill micro-creep settle
      if (
        Math.abs(input.engineAccelMps2) < 0.05 &&
        Math.hypot(this.speed, this.latVel) < 0.16 &&
        (input.brakeDecelMps2 > 0.1 || input.handbrake || Math.abs(input.engineAccelMps2) < 0.05)
      ) {
        this.speed *= Math.exp(-16 * h);
        this.latVel *= Math.exp(-20 * h);
        this.yawRate *= Math.exp(-20 * h);
        if (Math.hypot(this.speed, this.latVel) < 0.03) {
          this.speed = 0;
          this.latVel = 0;
          this.yawRate = 0;
        }
      }

      this.skidSmooth += (maxSkid - this.skidSmooth) * (1 - Math.exp(-h * 12));
      this.wheelspinSmooth += (maxSpin - this.wheelspinSmooth) * (1 - Math.exp(-h * 12));
      peakSkidFrame = Math.max(peakSkidFrame, this.skidSmooth);
      peakSpinFrame = Math.max(peakSpinFrame, this.wheelspinSmooth);
    }

    return {
      speed: this.speed,
      latVel: this.latVel,
      yawRate: this.yawRate,
      heaveOffset: this.heavePos,
      pitchRad: this.pitchRad,
      rollRad: this.rollRad,
      longAccel: this.longAccel,
      latAccel: this.latAccel,
      slipRatio: peakSkidFrame,
      wheelspinSlip: peakSpinFrame,
      wheelOmega: [
        this.wheels[0].angularVelocity,
        this.wheels[1].angularVelocity,
        this.wheels[2].angularVelocity,
        this.wheels[3].angularVelocity,
      ],
      wheelTravelM: [
        this.wheels[0].suspensionLength - this.wheels[0].suspensionRestLength * 0.5,
        this.wheels[1].suspensionLength - this.wheels[1].suspensionRestLength * 0.5,
        this.wheels[2].suspensionLength - this.wheels[2].suspensionRestLength * 0.5,
        this.wheels[3].suspensionLength - this.wheels[3].suspensionRestLength * 0.5,
      ],
    };
  }
}
