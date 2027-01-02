import type { Vector3 } from '@babylonjs/core';
import type { EngineNativeParams } from './vehiclePhysicsEngine';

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
  launchWheelspinScale?: number;
  handbrakePowerScale: number;
  stabilityControl: number;
  maxDriftAngleRad: number;
  speedLimitMps: number;
  maxReverseSpeedMps: number;
  draftFactor: number;
  nativeParams?: EngineNativeParams;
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
  slipAngleFront: number;
  slipAngleRear: number;
  brakeLock: number;
  /** Spin longitudinal bruto das rodas motrizes (0..1), sem o gate de velocidade do wheelspinSlip. */
  driveSpinRaw: number;
  /** Saturação da força lateral do pneu dianteiro (0..1 = no limite de aderência). */
  gripUseFront: number;
  /** Saturação da força lateral do pneu traseiro (0..1 = no limite de aderência). */
  gripUseRear: number;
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
  // Reused per-vehicle result buffers: callers consume the returned object synchronously.
  private readonly wheelOmegaOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly wheelTravelOut: [number, number, number, number] = [0, 0, 0, 0];
  private readonly result: ArcadeStepResult = {
    speed: 0,
    latVel: 0,
    yawRate: 0,
    longAccel: 0,
    latAccel: 0,
    wheelOmega: this.wheelOmegaOut,
    wheelTravelM: this.wheelTravelOut,
    heaveOffset: 0,
    wheelspinSlip: 0,
    slipRatio: 0,
    slipAngleFront: 0,
    slipAngleRear: 0,
    brakeLock: 0,
    driveSpinRaw: 0,
    gripUseFront: 0,
    gripUseRear: 0,
  };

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

    const native = params.nativeParams;
    const aeroDragScale = native ? clamp(native.aeroDragScale, 0.5, 1.8) : 1.0;
    const downforceScale = native ? clamp(native.downforceScale, 0.4, 2.0) : 1.0;
    const arbFrontScale = native ? clamp(native.antiRollFrontScale, 0.4, 2.0) : 1.0;
    const arbRearScale = native ? clamp(native.antiRollRearScale, 0.4, 2.0) : 1.0;
    const frontGripBias = native ? clamp(native.frontGripBias, 0.7, 1.3) : 1.0;
    const rearGripBias = native ? clamp(native.rearGripBias, 0.7, 1.3) : 1.0;
    const rollingDragScale = native ? clamp(native.havokRollingDragScale, 0.3, 2.5) : 1.0;
    const cornerStiffScale = native ? clamp(native.havokCornerStiffnessScale, 0.6, 1.6) : 1.0;
    const speedGripBoostScale = native ? clamp(native.havokSpeedGripBoostScale, 0.0, 2.0) : 1.0;
    const yawDampScale = native ? clamp(native.havokYawDampingScale, 0.4, 2.0) : 1.0;
    const brakeGripCapScale = native ? clamp(native.havokBrakeGripCapScale, 0.7, 1.5) : 1.0;
    const powerOversteerScale = native ? clamp(native.havokPowerOversteerScale, 0.2, 2.0) : 1.0;
    const slideCarryScale = native ? clamp(native.havokSlideCarryScale, 0.2, 2.0) : 1.0;
    const frontWeightOff = native ? clamp(native.havokFrontWeightOffset, -0.12, 0.12) : 0.0;
    const pitchDiveScale = native ? clamp(native.havokPitchDiveScale, 0.3, 2.0) : 1.0;
    const bodyRollScale = native ? clamp(native.havokBodyRollScale, 0.3, 2.0) : 1.0;
    const bodyDampScale = native ? clamp(native.havokBodyDampingScale, 0.5, 2.0) : 1.0;
    const heaveDampScale = native ? clamp(native.havokHeaveDampingScale, 0.5, 2.0) : 1.0;
    const launchSpinScale = clamp(params.launchWheelspinScale ?? 0.85, 0.0, 1.6);
    const activeFrontWeight = clamp(cfg.frontWeight + frontWeightOff, 0.32, 0.68);
    // Anti-roll balance: stiffer front slightly reduces front turn-in bite; stiffer rear frees tail rotation.
    const arbFrontGrip = 1.0 - (arbFrontScale - 1.0) * 0.08;
    const arbRearGrip = 1.0 - (arbRearScale - 1.0) * 0.11;
    const arbRollAvg = 0.5 * (arbFrontScale + arbRearScale);

    const vSq = this.speed * this.speed;
    const aeroDragAccel =
      (0.5 * 1.225 * cfg.dragCoefficient * aeroDragScale * cfg.frontArea * vSq) /
      Math.max(400, params.mass);
    const rollingDrag = (0.28 + avgOffRoad * 1.45 * offRoadPenalty) * rollingDragScale;

    let longAccel = params.engineAccelMps2;
    // Clear-but-forgiving longitudinal grip limit: excess brake demand saturates at the tire limit
    // and is reported as brakeLock so visuals/audio can pulse like ABS.
    let brakeLockOut = 0;
    let brakeDemand = params.brakeDecelMps2;
    if (brakeDemand > 0.4) {
      const brakeGripCap = params.peakLatAccelMps2 * surfaceGrip * 1.08 * brakeGripCapScale;
      const brakeRatio = brakeDemand / Math.max(1.5, brakeGripCap);
      brakeLockOut = clamp((brakeRatio - 0.80) / 0.25, 0, 1);
      if (brakeDemand > brakeGripCap) {
        brakeDemand = brakeGripCap;
      }
    }
    if (brakeDemand > 0) {
      if (this.speed > 0.25) {
        longAccel -= brakeDemand * surfaceGrip;
      } else if (this.speed < -0.25) {
        longAccel += brakeDemand * surfaceGrip;
      }
    }

    if (this.speed > 0.05) {
      longAccel -= aeroDragAccel + rollingDrag;
    } else if (this.speed < -0.05) {
      longAccel += aeroDragAccel + rollingDrag;
    }

    if (params.handbrake && Math.abs(this.speed) > 0.2) {
      // Player keeps more corner speed during handbrake drifts; NPCs keep the legacy scrub.
      const hbDecel = params.isNpc ? 6.2 : 4.4;
      longAccel -= Math.sign(this.speed) * (hbDecel * clamp(params.handbrakePowerScale, 0.5, 1.6));
    }

    const nextSpeed = clamp(
      this.speed + longAccel * dt,
      -params.maxReverseSpeedMps,
      params.speedLimitMps,
    );
    const actualLongAccel = (nextSpeed - prevSpeed) / dt;
    this.speed = nextSpeed;

    // Bicycle + brush tire lateral & yaw solver
    const a = params.wheelbase * (1 - activeFrontWeight);
    const b = params.wheelbase * activeFrontWeight;
    const avgSteer = 0.5 * (params.wheels[0].steerAngleRad + params.wheels[1].steerAngleRad);

    const speedSign = this.speed >= -0.3 ? 1 : -1;
    const vx = Math.max(0.8, Math.abs(this.speed));
    const downforceNorm =
      1.0 +
      ((cfg.frontDownforceCoeff + cfg.rearDownforceCoeff) * downforceScale * vSq) /
        Math.max(1000, params.mass * 9.81);
    // Progressive mid/high-speed lateral grip so corners feel planted (weaker in drift mode)
    const absSpeedNow = Math.abs(this.speed);
    const speedGripBoost = params.isDriftMode
      ? (params.isNpc ? 1.04 : 1.0 + 0.02 * speedGripBoostScale)
      : 1.0 + 0.10 * speedGripBoostScale * clamp((absSpeedNow - 10) / 30, 0, 1);
    const peakLat = params.peakLatAccelMps2 * surfaceGrip * downforceNorm * speedGripBoost;

    const alphaF =
      speedSign > 0
        ? avgSteer - Math.atan2(this.latVel + a * this.yawRate, vx)
        : -avgSteer - Math.atan2(-this.latVel - a * this.yawRate, vx);
    const alphaR =
      speedSign > 0
        ? -Math.atan2(this.latVel - b * this.yawRate, vx)
        : -Math.atan2(-this.latVel + b * this.yawRate, vx);

    const cornerStiff =
      (params.isNpc
        ? 14.5
        : params.isDriftMode
          ? 10.5
          : params.isSportMode
            ? 13.4
            : 13.0) * cornerStiffScale;

    let frontGripMult: number;
    let rearGripMult: number;
    let fyF: number;
    let fyR: number;
    let maxLatF: number;
    let maxLatR: number;
    let yawDampBase: number;

    if (params.isNpc) {
      // ---- NPC path: kept byte-for-byte equivalent to the previous model so AI lap times stay stable.
      frontGripMult =
        cfg.frontSideGrip *
        (params.isDriftMode ? 1.05 : params.isSportMode ? 1.04 : 1.0);
      rearGripMult =
        cfg.rearSideGrip *
        (params.handbrake ? 0.36 / clamp(params.handbrakePowerScale, 0.6, 1.5) : 1.0) *
        (params.isDriftMode
          ? 0.88 / clamp(params.driftSlideScale, 0.6, 1.5)
          : 1.05 + 0.05 * clamp(params.stabilityControl, 0, 1.5));
      maxLatF = peakLat * activeFrontWeight * frontGripMult * frontGripBias * arbFrontGrip;
      maxLatR = peakLat * (1 - activeFrontWeight) * rearGripMult * rearGripBias * arbRearGrip;
      fyF = clamp(alphaF * cornerStiff * maxLatF * 0.48, -maxLatF, maxLatF);
      fyR = clamp(alphaR * cornerStiff * maxLatR * 0.48, -maxLatR, maxLatR);
      yawDampBase = 6.5 * yawDampScale;
    } else {
      // ---- Player path (NFSU2-like): smooth saturating tire curve, throttle-driven power oversteer,
      // handbrake drift that can be sustained with throttle, and stability assist outside drift.
      frontGripMult =
        cfg.frontSideGrip * (params.isDriftMode ? 1.05 : params.isSportMode ? 1.03 : 1.0);

      let rearBase: number;
      if (params.isDriftMode) {
        // driftSlideScale: 0.65 (default) -> ~0.80 rear grip, 1.55 (Tokyo Drift) -> ~0.48.
        // Never above ~0.80 so Drift mode is always looser than Normal regardless of saved tuning.
        rearBase = clamp(0.74 / clamp(params.driftSlideScale, 0.65, 1.6), 0.42, 0.80);
      } else {
        rearBase = 1.06 + 0.05 * clamp(params.stabilityControl, 0, 1.5);
      }
      rearGripMult = cfg.rearSideGrip * rearBase;

      // Handbrake locks the rear axle: big lateral grip loss (stronger with handbrakePowerScale).
      if (params.handbrake) {
        const hbGrip = clamp(0.30 / clamp(params.handbrakePowerScale, 0.7, 1.5), 0.20, 0.42);
        rearGripMult *= hbGrip;
      }

      // Friction-circle / power oversteer: drive torque eats rear lateral grip.
      // RWD strongest, AWD mild, FWD none (FWD uses front tires to pull straight).
      const driveShare = cfg.drivetrain === 'rwd' ? 1.0 : cfg.drivetrain === 'awd' ? 0.5 : 0.0;
      const throttleLoad = clamp(
        params.engineAccelMps2 / Math.max(3.0, params.peakLatAccelMps2 * 0.55),
        0,
        1,
      );
      const slideGain = (params.isDriftMode ? 0.52 : params.isSportMode ? 0.34 : 0.30) * powerOversteerScale;
      rearGripMult *= 1 - clamp(driveShare * throttleLoad * slideGain, 0, 0.65);

      // Slide carry: once the tail is sliding and the driver stays on throttle, the spinning
      // rear tires keep reduced lateral grip. Lifting / straightening lets the car hook up cleanly.
      if (absSpeedNow > 7.0 && params.engineAccelMps2 > 2.0 && !params.handbrake) {
        const bodySlip = Math.atan2(-this.latVel, absSpeedNow);
        const slipMag = Math.abs(bodySlip);
        const hold = clamp((slipMag - 0.09) / 0.22, 0, 1);
        const persist = (params.isDriftMode ? 0.40 : 0.20) * slideCarryScale;
        rearGripMult *= 1 - clamp(hold * throttleLoad * driveShare * persist, 0, 0.52);
      }

      maxLatF = peakLat * activeFrontWeight * frontGripMult * frontGripBias * arbFrontGrip;
      maxLatR =
        peakLat * (1 - activeFrontWeight) * Math.max(0.1, rearGripMult * rearGripBias * arbRearGrip);
      // Smooth magic-formula-like curve: initial slope = cornerStiff, peak at ~2.6/cornerStiff rad
      // (~11.5 deg normal, ~14 deg drift) then a gentle plateau/falloff instead of a hard clamp.
      const curveB = 0.666 * cornerStiff;
      fyF = maxLatF * Math.sin(1.5 * Math.atan(curveB * alphaF));
      fyR = maxLatR * Math.sin(1.5 * Math.atan(curveB * alphaR));
      yawDampBase =
        (params.isDriftMode
          ? 1.1 + params.stabilityControl * 0.2
          : (2.3 + params.stabilityControl * 1.4) * (params.handbrake ? 0.65 : 1.0)) *
        yawDampScale;
    }

    let latAccel = (fyF + fyR) * speedSign - this.speed * this.yawRate;
    let yawAccel = ((a * fyF - b * fyR) * params.mass) / Math.max(400, params.yawInertia);

    // Yaw damping & stability control
    const yawDamp = yawDampBase * this.yawRate;
    yawAccel -= yawDamp;

    this.latVel += latAccel * dt;
    this.yawRate += yawAccel * dt;

    // Player stability & drift-angle controller.
    //  - Grip modes (no handbrake): catches slides above ~7 deg so the car stays planted and
    //    never spins, while still allowing a small, controllable power-slide.
    //  - Handbrake / Drift mode: holds the slide at a target angle driven by steering + throttle
    //    instead of locking it at a fixed wall, so throttle opens the angle, lifting closes it and
    //    countersteering / releasing the wheel brings the car cleanly back in line.
    if (!params.isNpc && Math.abs(this.speed) > 6.0) {
      const absSpd = Math.abs(this.speed);
      const bodySlip = Math.atan2(-this.latVel, absSpd);
      const slipMag = Math.abs(bodySlip);
      // A handbrake-initiated slide carries over into a controllable power slide while the driver
      // keeps throttle + steering into it; lifting or releasing the wheel lets the car hook up.
      const driftIntent =
        params.isDriftMode ||
        params.handbrake ||
        (slipMag > 0.10 && params.engineAccelMps2 > 2.0);
      if (driftIntent) {
        const slipDir = slipMag > 0.02 ? Math.sign(bodySlip) : Math.sign(avgSteer) || 1;
        const steerInto = clamp((avgSteer * slipDir) / 0.36, 0, 1);
        const throttleFactor = clamp(
          (params.engineAccelMps2 + 0.5) / Math.max(4.0, params.peakLatAccelMps2 * 0.40),
          0,
          1,
        );
        const baseMax = params.isDriftMode
          ? 0.62
          : params.handbrake
            ? 0.42
            : params.isSportMode
              ? 0.28
              : 0.24; // rad: ~35 deg Drift, ~24 deg handbrake, ~14-16 deg power slide
        const targetMag =
          Math.min(
            baseMax * (0.25 + 0.75 * throttleFactor) * (0.25 + 0.75 * steerInto),
            params.maxDriftAngleRad * 0.92,
          );
        const excess = slipMag - targetMag;
        if (excess > 0.01) {
          const rate =
            (params.isDriftMode ? 2.4 : 2.8) * (0.6 + 0.5 * params.stabilityControl) * excess * 6.0;
          const k = 1 - Math.exp(-rate * dt);
          this.latVel *= 1 - k;
          this.yawRate *= 1 - k * 0.9;
        } else if (excess < -0.025 && steerInto > 0.15 && throttleFactor > 0.12) {
          // Gentle drift assist rotates the car up to the target angle instead of waiting for it.
          const deficit = -excess;
          const assistRate =
            (params.isDriftMode ? 3.0 : 2.2) * deficit * (0.4 + 0.6 * throttleFactor) * steerInto;
          this.yawRate += slipDir * assistRate * dt;
        }
      } else {
        const excessSlip = clamp(Math.abs(bodySlip) - 0.12, 0, 0.5);
        if (excessSlip > 0) {
          const stabRate = (0.8 + params.stabilityControl * 1.0) * excessSlip * 5.0;
          const k = 1 - Math.exp(-stabRate * dt);
          this.latVel *= 1 - k;
          this.yawRate *= 1 - k * 0.75;
        }
      }
    }

    // Enforce max drift angle envelope (soft wall for players, hard legacy wall for NPCs)
    if (Math.abs(this.speed) > 2.2) {
      const maxLatAllowed = Math.tan(params.maxDriftAngleRad) * Math.abs(this.speed);
      if (Math.abs(this.latVel) > maxLatAllowed) {
        const excess = Math.abs(this.latVel) - maxLatAllowed;
        const stabRate = params.isNpc
          ? 6.0 + params.stabilityControl * 10.0
          : (params.isDriftMode ? 4.5 : 5.5 + params.stabilityControl * 2.5);
        this.latVel -= Math.sign(this.latVel) * excess * (1 - Math.exp(-stabRate * dt));
      }
    } else {
      this.latVel *= Math.exp(-12.0 * dt);
      this.yawRate *= Math.exp(-12.0 * dt);
    }

    const actualLatAccel = (this.latVel - prevLat) / dt + this.speed * this.yawRate;

    // Suspension pitch, roll & wheel travel articulation.
    // Sign convention (bodyShell.rotation.x/z, right-handed): +pitch = nose DOWN (brake dive),
    // -pitch = nose UP (accel squat); +roll = body leans to the car's right (outside of a left turn).
    const suspStiff = clamp(params.suspensionStiffnessScale, 0.5, 2.0);
    const wtScale = clamp(params.weightTransferScale, 0.4, 1.8);
    const pitchGain = actualLongAccel >= 0 ? 0.0022 : 0.0024; // squat ~1.1-1.5°, dive ~1.6-2.2°
    const targetPitch = clamp((-actualLongAccel * pitchGain * wtScale * pitchDiveScale) / suspStiff, -0.075, 0.085);
    const targetRoll = clamp(
      (actualLatAccel * 0.0052 * wtScale * bodyRollScale) / (suspStiff * arbRollAvg),
      -0.095,
      0.095,
    );

    const alphaBody = 1 - Math.exp(-11.0 * bodyDampScale * dt);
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
      (this.heaveOffset - gDelta * 0.35) * Math.exp(-9.0 * heaveDampScale * dt),
      -0.08,
      0.08,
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

    const speedMoveGate = clamp((Math.abs(this.speed) - 1.2) / 3.0, 0, 1);
    const driveSpinRaw = clamp(
      (Math.max(0, params.engineAccelMps2) / 16.0) * (1 - clamp(Math.abs(this.speed) / 28, 0, 0.85)) * (0.45 + 0.65 * launchSpinScale) +
        avgOffRoad * 0.28 * clamp(Math.abs(params.engineAccelMps2) / 8, 0, 1),
      0,
      1,
    );
    const wheelspinSlip = clamp(driveSpinRaw * speedMoveGate, 0, 1);
    const slipRatio = clamp(
      (Math.hypot(this.latVel, wheelspinSlip * 5.0) / Math.max(4.5, Math.abs(this.speed) * 0.65 + 4.5)) *
        speedMoveGate,
      0,
      1,
    );

    const out = this.result;
    out.speed = this.speed;
    out.latVel = this.latVel;
    out.yawRate = this.yawRate;
    out.longAccel = actualLongAccel;
    out.latAccel = actualLatAccel;
    this.wheelOmegaOut[0] = this.wheelOmega[0];
    this.wheelOmegaOut[1] = this.wheelOmega[1];
    this.wheelOmegaOut[2] = this.wheelOmega[2];
    this.wheelOmegaOut[3] = this.wheelOmega[3];
    this.wheelTravelOut[0] = this.wheelTravel[0];
    this.wheelTravelOut[1] = this.wheelTravel[1];
    this.wheelTravelOut[2] = this.wheelTravel[2];
    this.wheelTravelOut[3] = this.wheelTravel[3];
    out.heaveOffset = this.heaveOffset;
    out.wheelspinSlip = wheelspinSlip;
    out.slipRatio = slipRatio;
    out.slipAngleFront = alphaF;
    out.slipAngleRear = alphaR;
    out.brakeLock = brakeLockOut;
    out.driveSpinRaw = driveSpinRaw;
    out.gripUseFront = maxLatF > 1e-4 ? clamp(Math.abs(fyF) / maxLatF, 0, 1) : 0;
    out.gripUseRear = maxLatR > 1e-4 ? clamp(Math.abs(fyR) / maxLatR, 0, 1) : 0;
    return out;
  }
}
