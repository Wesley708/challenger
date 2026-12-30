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
  /** True while this rival is reacting as a full 3D rigid body in Rapier (sliding, spinning, tipping, flipping). */
  isDynamic3D: boolean;
  /** True on the single frame the rival settles and smoothly returns to AI control. */
  recovered: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  yawRate: number;
  quat: [number, number, number, number];
  centerLocalY: number;
  isFlipped: boolean;
  isAirborne: boolean;
  scrapeIntensity: number;
  scrapeX: number;
  scrapeY: number;
  scrapeZ: number;
  groundImpactSpeed: number;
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
  /** True when tilted far enough onto side/roof that quick-right action should be offered. */
  isBodyTiltWarning: boolean;
  /** True when the car is performing a standing burnout or low-speed donut. */
  isBurnoutOrDonut: boolean;
  /** True when all 4 wheels lost contact with the road slab. */
  isAirborne: boolean;
  /** 0..1 intensity when roof, side panels, or bumpers scrape against the asphalt. */
  bodyScrapeIntensity: number;
  /** Downward slam / landing impact speed (m/s) when chassis or wheels hit the asphalt hard. */
  groundImpactSpeed: number;
  /** World-space contact point under the lowest scraping part of the chassis. */
  scrapeContactX: number;
  scrapeContactY: number;
  scrapeContactZ: number;
  /** World-space chassis XZ velocity for directional scrape sparks and smoke. */
  scrapeVx: number;
  scrapeVz: number;
  /** World-space chassis center displacement caused by Rapier rival collision / roll. */
  deltaPosX: number;
  deltaPosZ: number;
  /** Subtle rear/front tire heat (0..1) built during drifts, burnouts, and donuts. */
  tireTempRear: number;
  tireTempFront: number;
  /** 0..1 physical curb rumble intensity for subtle camera tremor feedback. */
  curbRumbleIntensity: number;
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
  lastVy: number;
  lastVz: number;
  lastYawRate: number;
  lastAvX: number;
  lastAvZ: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  groundY: number;
  halfW: number;
  halfH: number;
  halfL: number;
  centerLocalY: number;
  mass: number;
  isDynamic3D: boolean;
  dynamicTimer: number;
  flippedTimer: number;
  calmTimer: number;
  touchedThisFrame: boolean;
}

// Single reference-counted RAPIER.World shared by all Rapier vehicles & rival proxy bodies
// so cars collide rigidly, bounce, spin, tip, and flip each other inside the same physics solver.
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
      const centerLocalY = inp.halfH + 0.14;
      let slot = this.rivals.get(inp.id);
      if (!slot) {
        const startY = inp.y + centerLocalY;
        const body = this.world.createRigidBody(
          this.R.RigidBodyDesc.dynamic()
            .setTranslation(inp.x, startY, inp.z)
            .setRotation({ x: 0, y: Math.sin(inp.yaw * 0.5), z: 0, w: Math.cos(inp.yaw * 0.5) })
            .setGravityScale(0)
            .setLinearDamping(0.06)
            .setAngularDamping(0.28)
            .setCanSleep(false),
        );
        const collider = this.world.createCollider(
          this.R.ColliderDesc.cuboid(inp.halfW, inp.halfH, inp.halfL)
            .setMassProperties(
              Math.max(600, inp.mass),
              { x: 0, y: -0.05, z: 0 },
              { x: inp.mass * 1.4, y: inp.mass * 1.85, z: inp.mass * 0.65 },
              { x: 0, y: 0, z: 0, w: 1 },
            )
            .setCollisionGroups(COLLISION_GROUP_CHASSIS)
            .setFriction(0.38)
            .setRestitution(0.28),
          body,
        );
        slot = {
          id: inp.id,
          body,
          collider,
          lastVx: inp.vx,
          lastVy: 0,
          lastVz: inp.vz,
          lastYawRate: inp.yawRate,
          lastAvX: 0,
          lastAvZ: 0,
          lastX: inp.x,
          lastY: startY,
          lastZ: inp.z,
          groundY: inp.y,
          halfW: inp.halfW,
          halfH: inp.halfH,
          halfL: inp.halfL,
          centerLocalY,
          mass: inp.mass,
          isDynamic3D: false,
          dynamicTimer: 0,
          flippedTimer: 0,
          calmTimer: 0,
          touchedThisFrame: true,
        };
        this.rivals.set(inp.id, slot);
      } else {
        slot.touchedThisFrame = true;
        slot.groundY = inp.y;
        slot.halfW = inp.halfW;
        slot.halfH = inp.halfH;
        slot.halfL = inp.halfL;
        slot.centerLocalY = centerLocalY;

        if (slot.isDynamic3D) {
          // Leave position, 3D quaternion, linear & angular velocity completely under Rapier's solver!
          const curP = slot.body.translation();
          const curLv = slot.body.linvel();
          const curAv = slot.body.angvel();
          slot.lastX = curP.x;
          slot.lastY = curP.y;
          slot.lastZ = curP.z;
          slot.lastVx = curLv.x;
          slot.lastVy = curLv.y;
          slot.lastVz = curLv.z;
          slot.lastYawRate = curAv.y;
          slot.lastAvX = curAv.x;
          slot.lastAvZ = curAv.z;
          continue;
        }

        slot.lastX = inp.x;
        slot.lastY = inp.y + centerLocalY;
        slot.lastZ = inp.z;
        slot.body.setTranslation({ x: inp.x, y: slot.lastY, z: inp.z }, true);
        slot.body.setRotation(
          { x: 0, y: Math.sin(inp.yaw * 0.5), z: 0, w: Math.cos(inp.yaw * 0.5) },
          true,
        );
      }
      slot.lastVx = inp.vx;
      slot.lastVy = 0;
      slot.lastVz = inp.vz;
      slot.lastYawRate = inp.yawRate;
      slot.lastAvX = 0;
      slot.lastAvZ = 0;
      slot.body.setGravityScale(0, true);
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

  public bounceRival(id: number, nx: number, nz: number, clampX: number, clampZ: number): number {
    const r = this.rivals.get(id);
    if (!r || !r.isDynamic3D) return 0;
    const p = r.body.translation();
    const lv = r.body.linvel();
    const vn = lv.x * nx + lv.z * nz;
    if (vn >= 0) {
      r.body.setTranslation({ x: clampX, y: p.y, z: clampZ }, true);
      return 0;
    }
    const impact = Math.abs(vn);
    const bounce = 0.42;
    const nextVx = (lv.x - (1 + bounce) * vn * nx) * 0.88;
    const nextVz = (lv.z - (1 + bounce) * vn * nz) * 0.88;
    r.body.setTranslation({ x: clampX, y: p.y, z: clampZ }, true);
    r.body.setLinvel({ x: nextVx, y: Math.max(lv.y, impact > 4 ? 1.2 : 0), z: nextVz }, true);
    const av = r.body.angvel();
    // Side barrier hit adds slight extra roll & spin kick
    r.body.setAngvel(
      {
        x: clamp(av.x + nz * clamp(impact * 0.16, 0, 2.2), -9, 9),
        y: clamp(av.y + (Math.random() - 0.5) * 1.4, -7.5, 7.5),
        z: clamp(av.z - nx * clamp(impact * 0.16, 0, 2.2), -9, 9),
      },
      true,
    );
    return impact;
  }

  public resetRivals(): void {
    for (const r of this.rivals.values()) {
      r.isDynamic3D = false;
      r.dynamicTimer = 0;
      r.flippedTimer = 0;
      r.calmTimer = 0;
      r.lastAvX = 0;
      r.lastAvZ = 0;
      r.lastVy = 0;
      try {
        r.body.setGravityScale(0, true);
        r.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      } catch {
        // ignore
      }
    }
    this.pendingImpulses.length = 0;
  }

  public collectRivalImpulses(dt = 1 / 60): RapierRivalImpulse[] {
    const safeDt = Math.max(1 / 240, Math.min(0.05, dt));
    this.pendingImpulses.length = 0;

    for (const r of this.rivals.values()) {
      let lv = r.body.linvel();
      let av = r.body.angvel();
      let pos = r.body.translation();
      let rot = r.body.rotation();

      const dvx = lv.x - r.lastVx;
      const dvy = lv.y - r.lastVy;
      const dvz = lv.z - r.lastVz;
      const dYawRate = av.y - r.lastYawRate;
      const dAvTilt = Math.hypot(av.x - r.lastAvX, av.z - r.lastAvZ);
      const horizImpact = Math.hypot(dvx, dvz);
      const impactSpeed = Math.hypot(dvx, dvy, dvz);

      const qx0 = rot.x;
      const qy0 = rot.y;
      const qz0 = rot.z;
      const qw0 = rot.w;
      const bfX0 = 2 * (qx0 * qz0 + qw0 * qy0);
      const bfZ0 = 1 - 2 * (qx0 * qx0 + qy0 * qy0);
      const yaw0 = Math.atan2(bfX0, bfZ0);
      const sinY0 = Math.sin(yaw0);
      const cosY0 = Math.cos(yaw0);

      let triggeredNow = false;
      // Activate full 3D dynamic reaction on meaningful collision (player->rival OR rival->rival)
      if (!r.isDynamic3D && (horizImpact > 1.75 || Math.abs(dYawRate) > 0.45 || dAvTilt > 0.35)) {
        r.isDynamic3D = true;
        r.dynamicTimer = 0;
        r.flippedTimer = 0;
        r.calmTimer = 0;
        triggeredNow = true;
        r.body.setGravityScale(1.0, true);

        // Compute lateral & longitudinal impulse relative to rival so T-bones lift/roll & corner hits spin!
        const latImp = dvx * cosY0 - dvz * sinY0;
        const longImp = dvx * sinY0 + dvz * cosY0;
        const kickStrength = clamp(horizImpact / 12.0, 0, 1.4);

        const nextVy = clamp(lv.y + Math.max(0, (horizImpact - 2.4) * 0.42), 0, 8.2);
        const nextVx = clamp(lv.x + dvx * 0.35, -72, 72);
        const nextVz = clamp(lv.z + dvz * 0.35, -72, 72);

        // Positive lateral impulse (pushing rival right) rotates top toward right (+roll around forward axis)
        const extraRoll = -Math.sign(latImp || 1) * clamp(Math.abs(latImp) * 0.32, 0, 5.2) * (0.65 + 0.55 * kickStrength);
        const extraPitch = Math.sign(longImp || 0) * clamp(Math.abs(longImp) * 0.14, 0, 2.8);
        const extraYaw = clamp(dYawRate * 1.45, -4.5, 4.5);

        r.body.setLinvel({ x: nextVx, y: nextVy, z: nextVz }, true);
        r.body.setAngvel(
          {
            x: clamp(av.x + cosY0 * extraPitch - sinY0 * extraRoll, -10, 10),
            y: clamp(av.y + extraYaw, -7.5, 7.5),
            z: clamp(av.z + sinY0 * extraPitch + cosY0 * extraRoll, -10, 10),
          },
          true,
        );
        lv = r.body.linvel();
        av = r.body.angvel();
      } else if (r.isDynamic3D && horizImpact > 2.6) {
        // Secondary slam while already dynamic — extra dramatic lift & tumble!
        const latImp = dvx * cosY0 - dvz * sinY0;
        const extraVy = clamp((horizImpact - 2.2) * 0.34, 0, 5.0);
        const extraRoll = -Math.sign(latImp || 1) * clamp(Math.abs(latImp) * 0.24, 0, 4.0);
        r.body.setLinvel({ x: lv.x, y: clamp(lv.y + extraVy, -12, 9.5), z: lv.z }, true);
        r.body.setAngvel(
          {
            x: clamp(av.x - sinY0 * extraRoll, -11, 11),
            y: clamp(av.y + dYawRate * 0.45, -8, 8),
            z: clamp(av.z + cosY0 * extraRoll, -11, 11),
          },
          true,
        );
        lv = r.body.linvel();
        av = r.body.angvel();
        r.calmTimer = 0;
      }

      if (!r.isDynamic3D) {
        // Still calm and flat — emit only light contact impulse if any
        if (horizImpact > 0.35 || Math.abs(dYawRate) > 0.15) {
          const invImp = 1 / Math.max(0.01, horizImpact);
          this.pendingImpulses.push({
            id: r.id,
            dvx: clamp(dvx, -26, 26),
            dvz: clamp(dvz, -26, 26),
            dYawRate: clamp(dYawRate, -6, 6),
            contactX: r.lastX - dvx * invImp * Math.min(r.halfW, r.halfL * 0.6),
            contactY: r.lastY + 0.12,
            contactZ: r.lastZ - dvz * invImp * Math.min(r.halfW, r.halfL * 0.6),
            impactSpeed: horizImpact,
            isDynamic3D: false,
            recovered: false,
            x: r.lastX,
            y: r.lastY,
            z: r.lastZ,
            vx: lv.x,
            vy: 0,
            vz: lv.z,
            yaw: yaw0,
            yawRate: av.y,
            quat: [qx0, qy0, qz0, qw0],
            centerLocalY: r.centerLocalY,
            isFlipped: false,
            isAirborne: false,
            scrapeIntensity: 0,
            scrapeX: r.lastX,
            scrapeY: r.groundY + 0.05,
            scrapeZ: r.lastZ,
            groundImpactSpeed: 0,
          });
        }
        r.body.setLinvel({ x: lv.x, y: 0, z: lv.z }, true);
        continue;
      }

      // Full 3D dynamic rival simulation: exact oriented-cuboid ground contact, friction, drag, and recovery
      r.dynamicTimer += safeDt;
      pos = r.body.translation();
      rot = r.body.rotation();
      lv = r.body.linvel();
      av = r.body.angvel();

      const qx = rot.x;
      const qy = rot.y;
      const qz = rot.z;
      const qw = rot.w;
      const bfX = 2 * (qx * qz + qw * qy);
      const bfY = 2 * (qy * qz - qw * qx);
      const bfZ = 1 - 2 * (qx * qx + qy * qy);
      const brX = 1 - 2 * (qy * qy + qz * qz);
      const blY = 2 * (qx * qy + qw * qz);
      const brZ = 2 * (qx * qz - qw * qy);
      const buX = 2 * (qx * qy - qw * qz);
      const buY = 1 - 2 * (qx * qx + qz * qz);
      const buZ = 2 * (qy * qz + qw * qx);

      const supportY =
        Math.abs(blY) * r.halfW + Math.abs(buY) * r.halfH + Math.abs(bfY) * r.halfL;
      const isTilted = buY < 0.90;
      const minY = r.groundY + (isTilted ? supportY : Math.max(supportY, r.centerLocalY));
      const preVy = lv.y;
      const preVx = lv.x;
      const preVz = lv.z;
      const horizSpd = Math.hypot(preVx, preVz);

      let groundImpactSpeed = 0;
      let onGround = false;
      if (pos.y <= minY) {
        onGround = true;
        if (preVy < -1.45) {
          groundImpactSpeed = Math.abs(preVy);
        }
        r.body.setTranslation({ x: pos.x, y: minY, z: pos.z }, true);

        const scraping = buY < 0.72;
        const dragRate = scraping ? 1.55 : 0.72;
        const dampXZ = Math.exp(-safeDt * dragRate);
        const nextVy = preVy < -1.1 ? -preVy * (scraping ? 0.22 : 0.14) : 0;

        // When upright on wheels, apply gentle progressive lateral tire grip so spinouts arc realistically
        const yaw = Math.atan2(bfX, bfZ);
        const sinY = Math.sin(yaw);
        const cosY = Math.cos(yaw);
        let vxD = preVx * dampXZ;
        let vzD = preVz * dampXZ;
        if (buY > 0.78 && r.dynamicTimer > 0.55) {
          const latV = vxD * cosY - vzD * sinY;
          const gripFactor = Math.exp(-safeDt * clamp((r.dynamicTimer - 0.55) * 1.4, 0.2, 2.8));
          const latNext = latV * gripFactor;
          const fwdV = vxD * sinY + vzD * cosY;
          vxD = sinY * fwdV + cosY * latNext;
          vzD = cosY * fwdV - sinY * latNext;
        }
        r.body.setLinvel({ x: vxD, y: nextVy, z: vzD }, true);

        const angDamp = Math.exp(-safeDt * (scraping ? 1.9 : 1.35));
        let nextAx = av.x * angDamp;
        let nextAy = av.y * Math.exp(-safeDt * (scraping ? 1.35 : 0.9));
        let nextAz = av.z * angDamp;

        // Gentle self-stabilizing spring ONLY when nearly upright (so tilted cars stay free to roll onto their roof!)
        if (buY > 0.80 && Math.hypot(av.x, av.z) < 2.2) {
          const uprightK = Math.exp(-safeDt * 4.5);
          nextAx *= uprightK;
          nextAz *= uprightK;
        }
        r.body.setAngvel({ x: nextAx, y: nextAy, z: nextAz }, true);

        pos = r.body.translation();
        lv = r.body.linvel();
        av = r.body.angvel();
      } else {
        // Airborne slight aerodynamic spin damping
        const airAng = Math.exp(-safeDt * 0.25);
        r.body.setAngvel({ x: av.x * airAng, y: av.y * airAng, z: av.z * airAng }, true);
        av = r.body.angvel();
      }

      // Compute exact contact point under lowest scraping chassis face/corner (roof, side panel, bumper)
      let scrapeIntensity = 0;
      let scrapeX = pos.x;
      let scrapeY = r.groundY + 0.05;
      let scrapeZ = pos.z;
      if ((onGround || pos.y <= minY + 0.08) && buY < 0.82 && (horizSpd > 0.9 || groundImpactSpeed > 1.4)) {
        const sx = blY > 0.04 ? -1 : blY < -0.04 ? 1 : 0;
        const sy = buY > 0.04 ? -1 : buY < -0.04 ? 1 : 0;
        const sz = bfY > 0.04 ? -1 : bfY < -0.04 ? 1 : 0;
        const flatX = Math.abs(blY) > 0.72 ? (Math.random() - 0.5) * 0.65 : sx * (0.85 + Math.random() * 0.15);
        const flatY = Math.abs(buY) > 0.72 ? sy * 0.95 : sy * 0.85;
        const flatZ = Math.abs(bfY) > 0.72 ? (Math.random() - 0.5) * 0.65 : sz * (0.80 + Math.random() * 0.20);
        const lx = flatX * r.halfW;
        const lyOff = flatY * r.halfH;
        const lz = flatZ * r.halfL;
        scrapeX = pos.x + brX * lx + buX * lyOff + bfX * lz;
        scrapeZ = pos.z + brZ * lx + buZ * lyOff + bfZ * lz;
        scrapeY = r.groundY + 0.05;
        const tiltFactor = clamp((0.82 - buY) / 0.55, 0.25, 1.0);
        const spdFactor = clamp(horizSpd / 18.0, 0, 1.0);
        const hitFactor = clamp(groundImpactSpeed / 8.0, 0, 1.0);
        scrapeIntensity = clamp(Math.max(spdFactor * tiltFactor, hitFactor * 0.75), 0, 1);
      }

      const isFlipped = buY < 0.35;
      const isAirborne = !onGround && pos.y > minY + 0.12;
      const angMag = Math.hypot(av.x, av.y, av.z);

      if (buY < 0.55) {
        r.flippedTimer += safeDt;
        r.calmTimer = 0;
      } else {
        r.flippedTimer = Math.max(0, r.flippedTimer - safeDt * 0.5);
        if (onGround && buY > 0.86 && angMag < 0.85) {
          r.calmTimer += safeDt;
        } else {
          r.calmTimer = 0;
        }
      }

      const yawOut = Math.atan2(bfX, bfZ);
      let recovered = false;
      const shouldRecover =
        (r.dynamicTimer > 1.35 && r.calmTimer > 0.85) ||
        (r.flippedTimer > 3.6 && horizSpd < 4.5) ||
        r.dynamicTimer > 8.5;
      if (shouldRecover) {
        recovered = true;
        r.isDynamic3D = false;
        r.dynamicTimer = 0;
        r.flippedTimer = 0;
        r.calmTimer = 0;
        const safeY = r.groundY + r.centerLocalY;
        r.body.setGravityScale(0, true);
        r.body.setTranslation({ x: pos.x, y: safeY, z: pos.z }, true);
        r.body.setRotation(
          { x: 0, y: Math.sin(yawOut * 0.5), z: 0, w: Math.cos(yawOut * 0.5) },
          true,
        );
        r.body.setLinvel({ x: lv.x * 0.6, y: 0, z: lv.z * 0.6 }, true);
        r.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        pos = r.body.translation();
        lv = r.body.linvel();
        av = r.body.angvel();
      }

      const emitContactSpeed = triggeredNow ? Math.max(horizImpact, 2.5) : horizImpact;
      const invImp = 1 / Math.max(0.01, emitContactSpeed);
      const contactX = emitContactSpeed > 1.2
        ? pos.x - dvx * invImp * Math.min(r.halfW, r.halfL * 0.6)
        : scrapeX;
      const contactZ = emitContactSpeed > 1.2
        ? pos.z - dvz * invImp * Math.min(r.halfW, r.halfL * 0.6)
        : scrapeZ;
      const contactY = emitContactSpeed > 1.2
        ? Math.max(r.groundY + 0.35, pos.y + (Math.random() - 0.3) * 0.25)
        : scrapeY;

      r.lastX = pos.x;
      r.lastY = pos.y;
      r.lastZ = pos.z;
      r.lastVx = lv.x;
      r.lastVy = lv.y;
      r.lastVz = lv.z;
      r.lastYawRate = av.y;
      r.lastAvX = av.x;
      r.lastAvZ = av.z;

      this.pendingImpulses.push({
        id: r.id,
        dvx: clamp(dvx, -26, 26),
        dvz: clamp(dvz, -26, 26),
        dYawRate: clamp(dYawRate, -6, 6),
        contactX,
        contactY,
        contactZ,
        impactSpeed: Math.max(emitContactSpeed, groundImpactSpeed),
        isDynamic3D: !recovered,
        recovered,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: lv.x,
        vy: lv.y,
        vz: lv.z,
        yaw: yawOut,
        yawRate: av.y,
        quat: recovered ? [0, Math.sin(yawOut * 0.5), 0, Math.cos(yawOut * 0.5)] : [qx, qy, qz, qw],
        centerLocalY: r.centerLocalY,
        isFlipped,
        isAirborne,
        scrapeIntensity,
        scrapeX,
        scrapeY,
        scrapeZ,
        groundImpactSpeed,
      });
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

/** Retrieve rigid-body velocity impulses and 3D dynamic rollover states for rival cars. */
export function consumeRapierRivalImpulses(dt = 1 / 60): RapierRivalImpulse[] {
  if (!sharedRapierWorld) return [];
  return sharedRapierWorld.collectRivalImpulses(dt);
}

/** Reset all rival proxy bodies back to upright flat driving mode. */
export function resetRapierRivals(): void {
  sharedRapierWorld?.resetRivals();
}

/** Bounce a dynamic 3D rival body off a track guardrail barrier. */
export function bounceRapierRival(
  id: number,
  nx: number,
  nz: number,
  clampX: number,
  clampZ: number,
): number {
  return sharedRapierWorld?.bounceRival(id, nx, nz, clampX, clampZ) ?? 0;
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
  private prevGroundContactCount = 4;
  private prevAirborneMinVy = 0;
  private tireTempRear = 0;
  private tireTempFront = 0;
  private curbRumblePhase = 0;
  private smoothPitchTransfer = 0;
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
    isBodyTiltWarning: false,
    isBurnoutOrDonut: false,
    isAirborne: false,
    bodyScrapeIntensity: 0,
    groundImpactSpeed: 0,
    scrapeContactX: 0,
    scrapeContactY: 0,
    scrapeContactZ: 0,
    scrapeVx: 0,
    scrapeVz: 0,
    deltaPosX: 0,
    deltaPosZ: 0,
    tireTempRear: 0,
    tireTempFront: 0,
    curbRumbleIntensity: 0,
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
    this.prevGroundContactCount = 4;
    this.prevAirborneMinVy = 0;
    this.tireTempRear = 0;
    this.tireTempFront = 0;
    this.curbRumblePhase = 0;
    this.smoothPitchTransfer = 0;
    this.wheelOmegaOut.fill(0);
    this.wheelTravelOut.fill(0);
    this.wheelContactOut.fill(true);
    this.bodyQuatOut[0] = 0;
    this.bodyQuatOut[1] = Math.sin(yaw * 0.5);
    this.bodyQuatOut[2] = 0;
    this.bodyQuatOut[3] = Math.cos(yaw * 0.5);
  }

  /** Instant upright recovery in place (keeps track progress and gentle damped momentum). */
  public rightNow(posX: number, avgGroundY: number, posZ: number, yaw: number): void {
    if (this.disposed) return;
    const lv = this.carBody.linvel();
    const targetBodyY = avgGroundY + this.wheelRadiusAvg + this.currentEqLen - this.wheelAttachY;
    const halfYaw = yaw * 0.5;
    const sinHY = Math.sin(halfYaw);
    const cosHY = Math.cos(halfYaw);

    this.floorBody.setTranslation({ x: posX, y: avgGroundY - ROAD_SLAB_HALF_H, z: posZ }, false);
    this.floorBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, false);
    this.carBody.setTranslation({ x: posX, y: targetBodyY + 0.14, z: posZ }, true);
    this.carBody.setRotation({ x: 0, y: sinHY, z: 0, w: cosHY }, true);
    this.carBody.setLinvel({ x: lv.x * 0.35, y: 1.5, z: lv.z * 0.35 }, true);
    this.carBody.setAngvel({ x: 0, y: 0, z: 0 }, true);

    this.bodyQuatOut[0] = 0;
    this.bodyQuatOut[1] = sinHY;
    this.bodyQuatOut[2] = 0;
    this.bodyQuatOut[3] = cosHY;
    this.upsideDownTimer = 0;
    this.rightingTimer = 0;
    this.prevGroundContactCount = 4;
    this.prevAirborneMinVy = 0;
    this.initializedPose = true;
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

    // Subtle tire thermal dynamics (player only): warms during drifts/burnouts/donuts, cools on straights
    const absSlipDegPre = Math.abs((Math.atan2(curLatVel, Math.max(2.0, absSpd)) * 180) / Math.PI);
    if (!this.isNpc && !wasFlipped) {
      const slipHeatRear =
        clamp((absSlipDegPre - 5.5) / 22.0, 0, 1) * clamp(absSpd / 10.0, 0, 1);
      const burnoutHeat = isStandingBurnout
        ? 1.15 * params.throttle
        : isDonutIntent
          ? 0.95 * params.throttle
          : 0;
      const hbHeat =
        params.handbrake && absSpd > 2.5 ? 0.78 * clamp(absSpd / 15.0, 0.25, 1.0) : 0;
      const rearHeatRate = Math.max(slipHeatRear * 0.56, burnoutHeat * 0.68, hbHeat * 0.46);
      const rearCoolRate = 0.075 + clamp(absSpd / 55.0, 0, 0.085);
      if (rearHeatRate > 0.04) {
        this.tireTempRear = clamp(
          this.tireTempRear + rearHeatRate * dt * (1.0 - this.tireTempRear * 0.22),
          0,
          1,
        );
      } else {
        this.tireTempRear = Math.max(0, this.tireTempRear - rearCoolRate * dt);
      }

      const frontHeatRate =
        clamp((absSlipDegPre - 10.0) / 24.0, 0, 1) * 0.30 +
        (params.brake > 0.5 && absSpd > 8.0 ? 0.28 : 0);
      if (frontHeatRate > 0.04) {
        this.tireTempFront = clamp(this.tireTempFront + frontHeatRate * dt, 0, 1);
      } else {
        this.tireTempFront = Math.max(0, this.tireTempFront - 0.11 * dt);
      }
    } else {
      this.tireTempRear = Math.max(0, this.tireTempRear - 0.16 * dt);
      this.tireTempFront = Math.max(0, this.tireTempFront - 0.16 * dt);
    }

    const rearHeatGripMult = 1.0 - this.tireTempRear * 0.14;
    const rearHeatSideMult = 1.0 - this.tireTempRear * 0.17;
    const frontHeatGripMult =
      1.0 + Math.sin(this.tireTempFront * Math.PI) * 0.03 - this.tireTempFront * 0.05;

    // Stronger longitudinal weight transfer for sharper front bite on braking & rear plant on launch
    const longShift = clamp((-this.lastLongAccel / 15.0) * 0.19 * weightTransferScale, -0.25, 0.25);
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
        ? frontGripScale * frontHeatGripMult * (1.0 + longShift) * trailBrakeFrontBoost
        : rearGripScale * rearHeatGripMult * (1.0 - longShift) * trailBrakeRearLoosen;
      const sideStiff =
        (isFront
          ? (isDrift ? 1.0 : 0.98) * frontSideScale * trailBrakeFrontBoost * (isDonutIntent ? 1.18 : 1.0)
          : (isDrift ? 0.76 : 1.12) * rearSideScale * rearHeatSideMult * trailBrakeRearLoosen * donutRearSideMult) *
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

    // Expressive longitudinal pitch dive (braking) & squat (hard launch/throttle) around local left axis
    let extraForceX = 0;
    let extraForceY = 0;
    let extraForceZ = 0;
    let curbRumbleIntensity = 0;
    const groundedPre = this.prevGroundContactCount > 0;
    if (!wasFlipped && groundedPre) {
      let targetPitchDrive = clamp((-this.lastLongAccel / 15.0) * 0.45, -0.75, 0.75);
      if (params.brake > 0.06 && curFwdSpd > 1.2) {
        targetPitchDrive += params.brake * clamp(curFwdSpd / 12.0, 0.35, 1.0) * 0.95;
      } else if (isStandingBurnout) {
        targetPitchDrive -= params.throttle * 0.52;
      } else if (params.throttle > 0.12 && curFwdSpd >= -0.5) {
        targetPitchDrive -= params.throttle * clamp(1.0 - Math.max(0, curFwdSpd) / 40.0, 0.28, 1.0) * 0.85;
      }
      targetPitchDrive = clamp(targetPitchDrive, -1.25, 1.25);
      this.smoothPitchTransfer = damp(this.smoothPitchTransfer, targetPitchDrive, 10.5, dt);
      const pitchTorque = clamp(
        this.smoothPitchTransfer * this.spec.mass * 2.25 * weightTransferScale,
        -this.spec.mass * 3.9,
        this.spec.mass * 3.9,
      );
      torqX += bodyCosY * pitchTorque;
      torqZ += -bodySinY * pitchTorque;
    } else {
      this.smoothPitchTransfer = damp(this.smoothPitchTransfer, 0, 8.0, dt);
    }

    // Power-oversteer donut torque lets RWD/AWD whip crisp 360° donuts right in place!
    if (isDonutIntent && Math.abs(rawSteer) > 0.25) {
      const donutDir = Math.sign(rawSteer);
      const rearTorqueBias = this.drivetrain === 'rwd' ? 1.15 : this.drivetrain === 'awd' ? 0.92 : 0.72;
      const heatDonutBoost = 1.0 + this.tireTempRear * 0.16;
      const targetDonutYaw = donutDir * (2.6 + 1.45 * params.throttle) * heatDonutBoost;
      const yawDeficit = targetDonutYaw - curAv.y;
      torqY +=
        yawDeficit *
        this.spec.mass *
        2.85 *
        rearTorqueBias *
        heatDonutBoost *
        params.throttle *
        Math.abs(rawSteer);
    }
    // Slight tail-kick during standing brake-stand burnout when steering
    if (isStandingBurnout && Math.abs(rawSteer) > 0.25) {
      torqY += Math.sign(rawSteer) * this.spec.mass * 2.15 * params.throttle * Math.abs(rawSteer);
    }

    // Rhythmic curb (zebra) trepidation + asymmetric grass/dirt pull (when 2 wheels drop off asphalt)
    const leftCurb = Math.max(w0.curbFactor, w2.curbFactor);
    const rightCurb = Math.max(w1.curbFactor, w3.curbFactor);
    const frontCurb = Math.max(w0.curbFactor, w1.curbFactor);
    const rearCurb = Math.max(w2.curbFactor, w3.curbFactor);
    const maxCurb = Math.max(leftCurb, rightCurb);

    const leftOff = (clamp(w0.offRoadBlend, 0, 1) + clamp(w2.offRoadBlend, 0, 1)) * 0.5;
    const rightOff = (clamp(w1.offRoadBlend, 0, 1) + clamp(w3.offRoadBlend, 0, 1)) * 0.5;
    const avgOff = (leftOff + rightOff) * 0.5;
    const offDiff = leftOff - rightOff;

    if (!wasFlipped && groundedPre) {
      if (maxCurb > 0.08 && absSpd > 2.2) {
        const curbSpdScale = clamp(absSpd / 16.0, 0.25, 1.15);
        const curbMag = clamp((maxCurb - 0.08) / 0.65, 0, 1) * clamp(curbSpdScale, 0.25, 1.0);
        curbRumbleIntensity = curbMag;
        this.curbRumblePhase += dt * (36.0 + Math.min(absSpd, 70.0) * 1.15);
        const rMain = Math.sin(this.curbRumblePhase);
        const rAlt = Math.sin(this.curbRumblePhase * 1.63 + 1.1);
        const rPunch = Math.sign(rMain) * Math.pow(Math.abs(rMain), 0.65);

        extraForceY += rPunch * this.spec.mass * 1.85 * curbMag;
        const curbSideDiff = leftCurb - rightCurb;
        const curbRollT =
          -curbSideDiff * (0.42 + 0.72 * rPunch) * this.spec.mass * 1.65 * curbSpdScale;
        torqX += bodySinY * curbRollT;
        torqZ += bodyCosY * curbRollT;

        const curbPitchT =
          -(frontCurb - rearCurb) * rAlt * this.spec.mass * 0.75 * curbSpdScale;
        torqX += bodyCosY * curbPitchT;
        torqZ += -bodySinY * curbPitchT;

        // Slight nibble toward whichever side rides the raised zebra
        torqY += curbSideDiff * (0.35 + 0.65 * Math.abs(rMain)) * this.spec.mass * 0.68 * curbSpdScale;
      }

      if ((Math.abs(offDiff) > 0.04 || avgOff > 0.05) && absSpd > 1.8) {
        const offTerrainMult = this.isOffroad ? 0.35 : 1.0;
        const offSpdScale = clamp(absSpd / 18.0, 0.22, 1.2);
        const fwdSign = curFwdSpd >= 0 ? 1 : -1;

        // Differential rolling resistance pulls the car toward the grass/dirt side when only 2 wheels leave asphalt
        if (Math.abs(offDiff) > 0.04) {
          torqY += offDiff * fwdSign * this.spec.mass * 2.55 * offSpdScale * offTerrainMult;
          const offRollBump =
            Math.sin(this.curbRumblePhase * 0.61 + 0.7) * Math.abs(offDiff) * this.spec.mass * 0.72 * offSpdScale;
          if (maxCurb <= 0.08) {
            this.curbRumblePhase += dt * (22.0 + Math.min(absSpd, 60.0) * 0.65);
          }
          torqX += bodySinY * offRollBump;
          torqZ += bodyCosY * offRollBump;
        }
        // Subtle off-road drag force slowing grass/dirt excursions
        if (avgOff > 0.05) {
          const offDrag =
            avgOff * this.spec.mass * (this.isOffroad ? 0.52 : 1.42) * clamp(absSpd / 12.0, 0.2, 1.45);
          extraForceX += bodySinY * offDrag * -fwdSign;
          extraForceZ += bodyCosY * offDrag * -fwdSign;
        }
      }
    }

    if (Math.abs(extraForceX) > 1.0 || Math.abs(extraForceY) > 1.0 || Math.abs(extraForceZ) > 1.0) {
      this.carBody.addForce({ x: extraForceX, y: extraForceY, z: extraForceZ }, true);
    }

    // Curb/lateral rollover trip impulse: aggressive high-speed sideways slides or riding tall curbs can genuinely tip & flip the car!
    if (!wasFlipped) {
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

    // ESC yaw stabilization (OFF during donuts, burnouts, handbrake & rollover; gently relaxes as rear tires warm up!)
    if (!params.handbrake && !isBurnoutOrDonut && !wasFlipped && absSpd > 7.5) {
      const brakingBoost = params.brake > 0.25 ? 1.25 : 1.0;
      const heatEscRelax = 1.0 - this.tireTempRear * 0.28;
      const escGain =
        (isDrift ? 0.55 : isSport ? 0.88 : 0.96) *
        brakingBoost *
        heatEscRelax *
        clamp(tune.stabilityControl, 0.15, 1.5);
      const desiredYaw = clamp((curFwdSpd * Math.tan(steerAngle)) / this.spec.wheelbase, -1.65, 1.65);
      const excessYaw = curAv.y - desiredYaw;
      if (Math.abs(excessYaw) > 0.12) {
        torqY -= excessYaw * this.spec.mass * 5.2 * escGain;
      }
      const slipRad = Math.atan2(curLatVel, Math.max(2.0, absSpd));
      const slipDeg = Math.abs((slipRad * 180) / Math.PI);
      const slipStartDeg = (isDrift ? 15.0 : 5.5) * maxDriftAngleScale + this.tireTempRear * 5.0;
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
    const brX = 1 - 2 * (qy * qy + qz * qz);
    const blY = 2 * (qx * qy + qw * qz);
    const brZ = 2 * (qx * qz - qw * qy);
    const buX = 2 * (qx * qy - qw * qz);
    const buY = 1 - 2 * (qx * qx + qz * qz);
    const buZ = 2 * (qy * qz + qw * qx);

    // Exact world-Y half-extent of the rotated car cuboid so roof/sides/bumpers never penetrate asphalt
    const supportYPost =
      Math.abs(blY) * this.boxW + Math.abs(buY) * this.boxH + Math.abs(bfY) * this.boxL;
    const isTiltedNow = buY < 0.90;
    const minPostY = params.avgGroundY + (isTiltedNow ? supportYPost : Math.min(supportYPost, this.wheelRadiusAvg * 0.85));
    const preClampVy = postLv.y;
    const preClampVx = postLv.x;
    const preClampVz = postLv.z;
    let bodyGroundHit = false;
    let groundImpactSpeed = 0;
    if (postPos.y < minPostY) {
      bodyGroundHit = true;
      if (preClampVy < -1.35) {
        groundImpactSpeed = Math.abs(preClampVy);
      }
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

    // Compute exact contact point under the lowest chassis face/corner (roof, side panel, or bumper)
    const bodyNearGround = bodyGroundHit || postPos.y <= minPostY + 0.08;
    const chassisHorizSpd = Math.hypot(preClampVx, preClampVz);
    let bodyScrapeIntensity = 0;
    let scrapeContactX = postPos.x;
    let scrapeContactY = params.avgGroundY + 0.05;
    let scrapeContactZ = postPos.z;
    if (bodyNearGround && buY < 0.82 && (chassisHorizSpd > 0.9 || groundImpactSpeed > 1.35)) {
      const sx = blY > 0.04 ? -1 : blY < -0.04 ? 1 : 0;
      const sy = buY > 0.04 ? -1 : buY < -0.04 ? 1 : 0;
      const sz = bfY > 0.04 ? -1 : bfY < -0.04 ? 1 : 0;
      // Blend flat-face contact slightly toward center so sparks/smoke dance along the roof, door, or bumper
      const flatX = Math.abs(blY) > 0.72 ? (Math.random() - 0.5) * 0.65 : sx * (0.85 + Math.random() * 0.15);
      const flatY = Math.abs(buY) > 0.72 ? sy * 0.95 : sy * 0.85;
      const flatZ = Math.abs(bfY) > 0.72 ? (Math.random() - 0.5) * 0.65 : sz * (0.80 + Math.random() * 0.20);
      const lx = flatX * this.boxW;
      const lyOff = flatY * this.boxH;
      const lz = flatZ * this.boxL;
      scrapeContactX = postPos.x + brX * lx + buX * lyOff + bfX * lz;
      scrapeContactZ = postPos.z + brZ * lx + buZ * lyOff + bfZ * lz;
      scrapeContactY = params.avgGroundY + 0.05;

      const tiltFactor = clamp((0.82 - buY) / 0.55, 0.25, 1.0);
      const spdFactor = clamp(chassisHorizSpd / 18.0, 0, 1.0);
      const hitFactor = clamp(groundImpactSpeed / 8.0, 0, 1.0);
      bodyScrapeIntensity = clamp(Math.max(spdFactor * tiltFactor, hitFactor * 0.75), 0, 1);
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

    // Detect hard airborne wheel touchdowns so jumps deliver a weighty camera thump
    const isNowAirborne = contactCount === 0;
    if (isNowAirborne) {
      if (preClampVy < this.prevAirborneMinVy) {
        this.prevAirborneMinVy = preClampVy;
      }
    } else if (this.prevGroundContactCount === 0 && this.prevAirborneMinVy < -2.2) {
      groundImpactSpeed = Math.max(groundImpactSpeed, Math.abs(this.prevAirborneMinVy));
      this.prevAirborneMinVy = 0;
    } else {
      this.prevAirborneMinVy = 0;
    }
    this.prevGroundContactCount = contactCount;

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
    res.isBodyTiltWarning = buY < 0.58;
    res.isBurnoutOrDonut = isBurnoutOrDonut;
    res.isAirborne = isNowAirborne;
    res.bodyScrapeIntensity = bodyScrapeIntensity;
    res.groundImpactSpeed = groundImpactSpeed;
    res.scrapeContactX = scrapeContactX;
    res.scrapeContactY = scrapeContactY;
    res.scrapeContactZ = scrapeContactZ;
    res.scrapeVx = preClampVx;
    res.scrapeVz = preClampVz;
    res.deltaPosX = postPos.x - curPosPre.x;
    res.deltaPosZ = postPos.z - curPosPre.z;
    res.tireTempRear = this.tireTempRear;
    res.tireTempFront = this.tireTempFront;
    res.curbRumbleIntensity = curbRumbleIntensity;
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
