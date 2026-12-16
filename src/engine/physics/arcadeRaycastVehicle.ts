import type { Vector3 } from '@babylonjs/core';

export interface ArcadeVehicleConfig {
  drivetrain: 'rwd' | 'fwd' | 'awd';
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

export interface ArcadeWheelOptions {
  positionLocal: Vector3;
  suspensionRestLength: number;
  suspensionForce: number;
  suspensionDamping: number;
  sideForce: number;
  sideForcePositionRatio: number;
  radius: number;
  isFront: boolean;
}

export class ArcadeRaycastWheel {
  public readonly options: ArcadeWheelOptions;
  public travel = 0;

  constructor(options: ArcadeWheelOptions) {
    this.options = options;
  }
}

export interface ArcadeAntiRollAxle {
  wheelA: number;
  wheelB: number;
  force: number;
}

export interface ArcadeWheelStepInput {
  steerAngleRad: number;
  groundY: number;
  offRoadBlend: number;
}

export interface ArcadeStepParams {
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

export interface ArcadeStepResult {
  speed: number;
  latVel: number;
  yawRate: number;
  longAccel: number;
  latAccel: number;
  wheelOmega: [number, number, number, number];
  wheelTravelM: [number, number, number, number];
  heaveOffset: number;
  wheelspinSlip: number;
  slipRatio: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class ArcadeRaycastVehicle {
  public readonly config: ArcadeVehicleConfig;
  public readonly wheels: ArcadeRaycastWheel[] = [];
  public readonly antiRollAxles: ArcadeAntiRollAxle[] = [];

  public pitchRad = 0;
  public rollRad = 0;

  private speed = 0;
  private latVel = 0;
  private yawRate = 0;
  private wheelOmega: [number, number, number, number] = [0, 0, 0, 0];
  private wheelTravel: [number, number, number, number] = [0, 0, 0, 0];
  private heaveOffset = 0;
  private prevGroundMean = 0;
  private groundInitialized = false;

  constructor(config: ArcadeVehicleConfig) {
    this.config = config;
  }

  public addWheel(wheel: ArcadeRaycastWheel): void {
    this.wheels.push(wheel);
  }

  public addAntiRollAxle(axle: ArcadeAntiRollAxle): void {
    this.antiRollAxles.push(axle);
  }

  public reset(): void {
    this.speed = 0;
    this.latVel = 0;
    this.yawRate = 0;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.heaveOffset = 0;
    this.groundInitialized = false;
    this.wheelOmega = [0, 0, 0, 0];
    this.wheelTravel = [0, 0, 0, 0];
  }

  public syncExternalVelocities(speed: number, latVel: number, yawRate: number): void {
    this.speed = speed;
    this.latVel = latVel;
    this.yawRate = yawRate;
  }

  public step(params: ArcadeStepParams): ArcadeStepResult {
    const dt = Math.max(1 / 240, Math.min(0.05, params.dt));
    const cfg = this.config;
    const prevSpeed = this.speed;
    const prevLat = this.latVel;

    const avgOffRoad =
      (params.wheels[0].offRoadBlend +
        params.wheels[1].offRoadBlend +
        params.wheels[2].offRoadBlend +
        params.wheels[3].offRoadBlend) *
      0.25;
    const offRoadPenalty = clamp(1 - params.offRoadRetention, 0.1, 1);
    const surfaceGrip =
      1.0 - avgOffRoad * (1.0 - clamp(0.62 * params.offRoadGripScale, 0.35, 1.0)) * offRoadPenalty;

    const vSq = this.speed * this.speed;
    const aeroDragAccel =
      (0.5 * 1.225 * cfg.dragCoefficient * cfg.frontArea * vSq) / Math.max(400, params.mass);
    const rollingDrag = 0.28 + avgOffRoad * 1.45 * offRoadPenalty;

    let longAccel = params.engineAccelMps2;
    if (params.brakeDecelMps2 > 0) {
      if (this.speed > 0.25) {
        longAccel -= params.brakeDecelMps2 * surfaceGrip;
      } else if (this.speed < -0.25) {
        longAccel += params.brakeDecelMps2 * surfaceGrip;
      }
    }

    if (this.speed > 0.05) {
      longAccel -= aeroDragAccel + rollingDrag;
    } else if (this.speed < -0.05) {
      longAccel += aeroDragAccel + rollingDrag;
    }

    if (params.handbrake && Math.abs(this.speed) > 0.2) {
      longAccel -= Math.sign(this.speed) * (6.2 * clamp(params.handbrakePowerScale, 0.5, 1.6));
    }

    const nextSpeed = clamp(
      this.speed + longAccel * dt,
      -params.maxReverseSpeedMps,
      params.speedLimitMps,
    );
    const actualLongAccel = (nextSpeed - prevSpeed) / dt;
    this.speed = nextSpeed;

    // Bicycle + brush tire lateral & yaw solver
    const a = params.wheelbase * (1 - cfg.frontWeight);
    const b = params.wheelbase * cfg.frontWeight;
    const avgSteer = 0.5 * (params.wheels[0].steerAngleRad + params.wheels[1].steerAngleRad);

    const speedSign = this.speed >= -0.3 ? 1 : -1;
    const vx = Math.max(0.8, Math.abs(this.speed));
    const downforceNorm =
      1.0 +
      ((cfg.frontDownforceCoeff + cfg.rearDownforceCoeff) * vSq) /
        Math.max(1000, params.mass * 9.81);
    const peakLat = params.peakLatAccelMps2 * surfaceGrip * downforceNorm;

    const frontGripMult =
      cfg.frontSideGrip *
      (params.isDriftMode ? 1.05 : params.isSportMode ? 1.02 : 1.0);
    const rearGripMult =
      cfg.rearSideGrip *
      (params.handbrake ? 0.36 / clamp(params.handbrakePowerScale, 0.6, 1.5) : 1.0) *
      (params.isDriftMode ? 0.88 / clamp(params.driftSlideScale, 0.6, 1.5) : 1.0);

    const alphaF =
      speedSign > 0
        ? avgSteer - Math.atan2(this.latVel + a * this.yawRate, vx)
        : -avgSteer - Math.atan2(-this.latVel - a * this.yawRate, vx);
    const alphaR =
      speedSign > 0
        ? -Math.atan2(this.latVel - b * this.yawRate, vx)
        : -Math.atan2(-this.latVel + b * this.yawRate, vx);

    const cornerStiff = params.isNpc ? 14.5 : params.isDriftMode ? 10.5 : 12.6;
    const maxLatF = peakLat * cfg.frontWeight * frontGripMult;
    const maxLatR = peakLat * (1 - cfg.frontWeight) * rearGripMult;

    const fyF = clamp(alphaF * cornerStiff * maxLatF * 0.48, -maxLatF, maxLatF);
    const fyR = clamp(alphaR * cornerStiff * maxLatR * 0.48, -maxLatR, maxLatR);

    let latAccel = (fyF + fyR) * speedSign - this.speed * this.yawRate;
    let yawAccel = ((a * fyF - b * fyR) * params.mass) / Math.max(400, params.yawInertia);

    // Yaw damping & stability control
    const yawDamp = (params.isNpc ? 6.5 : 4.2 + params.stabilityControl * 2.6) * this.yawRate;
    yawAccel -= yawDamp;

    this.latVel += latAccel * dt;
    this.yawRate += yawAccel * dt;

    // Enforce max drift angle envelope
    if (Math.abs(this.speed) > 2.2) {
      const maxLatAllowed = Math.tan(params.maxDriftAngleRad) * Math.abs(this.speed);
      if (Math.abs(this.latVel) > maxLatAllowed) {
        const excess = Math.abs(this.latVel) - maxLatAllowed;
        const stabRate = 6.0 + params.stabilityControl * 10.0;
        this.latVel -= Math.sign(this.latVel) * excess * (1 - Math.exp(-stabRate * dt));
      }
    } else {
      this.latVel *= Math.exp(-12.0 * dt);
      this.yawRate *= Math.exp(-12.0 * dt);
    }

    const actualLatAccel = (this.latVel - prevLat) / dt + this.speed * this.yawRate;

    // Suspension pitch, roll & wheel travel articulation
    const suspStiff = clamp(params.suspensionStiffnessScale, 0.5, 2.0);
    const wtScale = clamp(params.weightTransferScale, 0.4, 1.8);
    const targetPitch = clamp((actualLongAccel * 0.0026 * wtScale) / suspStiff, -0.055, 0.055);
    const targetRoll = clamp((-actualLatAccel * 0.0032 * wtScale) / suspStiff, -0.075, 0.075);

    const alphaBody = 1 - Math.exp(-11.0 * dt);
    this.pitchRad += (targetPitch - this.pitchRad) * alphaBody;
    this.rollRad += (targetRoll - this.rollRad) * alphaBody;

    const gMean =
      (params.wheels[0].groundY +
        params.wheels[1].groundY +
        params.wheels[2].groundY +
        params.wheels[3].groundY) *
      0.25;
    if (!this.groundInitialized) {
      this.prevGroundMean = gMean;
      this.groundInitialized = true;
    }
    const gDelta = gMean - this.prevGroundMean;
    this.prevGroundMean = gMean;
    this.heaveOffset = clamp(
      (this.heaveOffset - gDelta * 0.35) * Math.exp(-9.0 * dt),
      -0.06,
      0.06,
    );

    const frontPitchTerm = (params.wheelbase * 0.5) * this.pitchRad;
    const rearPitchTerm = -(params.wheelbase * 0.5) * this.pitchRad;
    const frontRollTerm = params.frontHalfTrack * this.rollRad;
    const rearRollTerm = params.rearHalfTrack * this.rollRad;

    this.wheelTravel[0] = clamp(frontPitchTerm + frontRollTerm + (params.wheels[0].groundY - gMean), -0.09, 0.09);
    this.wheelTravel[1] = clamp(frontPitchTerm - frontRollTerm + (params.wheels[1].groundY - gMean), -0.09, 0.09);
    this.wheelTravel[2] = clamp(rearPitchTerm + rearRollTerm + (params.wheels[2].groundY - gMean), -0.09, 0.09);
    this.wheelTravel[3] = clamp(rearPitchTerm - rearRollTerm + (params.wheels[3].groundY - gMean), -0.09, 0.09);

    for (let i = 0; i < 4; i++) {
      const r = this.wheels[i]?.options.radius ?? 0.34;
      let omega = this.speed / Math.max(0.15, r);
      const isRear = i >= 2;
      if (params.handbrake && isRear) {
        omega *= 0.12;
      } else if (
        params.engineAccelMps2 > 2.5 &&
        ((cfg.drivetrain === 'rwd' && isRear) ||
          (cfg.drivetrain === 'fwd' && !isRear) ||
          cfg.drivetrain === 'awd')
      ) {
        omega += (params.engineAccelMps2 / Math.max(0.15, r)) * 0.18;
      }
      this.wheelOmega[i] = omega;
    }

    const wheelspinSlip = clamp(
      (Math.max(0, params.engineAccelMps2) / 14.0) * (1 - clamp(Math.abs(this.speed) / 28, 0, 0.85)) +
        (avgOffRoad * 0.28 * clamp(Math.abs(params.engineAccelMps2) / 8, 0, 1)),
      0,
      1,
    );
    const slipRatio = clamp(
      Math.hypot(this.latVel, wheelspinSlip * 5.0) / Math.max(4.5, Math.abs(this.speed) * 0.65 + 4.5),
      0,
      1,
    );

    return {
      speed: this.speed,
      latVel: this.latVel,
      yawRate: this.yawRate,
      longAccel: actualLongAccel,
      latAccel: actualLatAccel,
      wheelOmega: [this.wheelOmega[0], this.wheelOmega[1], this.wheelOmega[2], this.wheelOmega[3]],
      wheelTravelM: [this.wheelTravel[0], this.wheelTravel[1], this.wheelTravel[2], this.wheelTravel[3]],
      heaveOffset: this.heaveOffset,
      wheelspinSlip,
      slipRatio,
    };
  }
}
