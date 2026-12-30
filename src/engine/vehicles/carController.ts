import {
  Color3,
  Light,
  Mesh,
  MeshBuilder,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
  Quaternion,
  Scene,
  ShaderMaterial,
  SpotLight,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import type { CollisionSparkEvent } from '../effects/collisionSparks';
import {
  ArcadeRaycastVehicle,
  ArcadeRaycastWheel,
  type ArcadeVehicleConfig,
} from '../physics/arcadeRaycastVehicle';
import type { JoltVehiclePhysics } from '../physics/joltVehiclePhysics';
import type { RapierVehiclePhysics } from '../physics/rapierVehiclePhysics';
import type { AmmoVehiclePhysics } from '../physics/ammoVehiclePhysics';
import type { CannonVehiclePhysics } from '../physics/cannonVehiclePhysics';

// Lazily-loaded native physics engines: dynamic import() keeps their WASM/JS
// runtimes out of the initial bundle (they are only fetched when the player
// or an NPC selects that engine in the settings/HUD).
type JoltPhysicsModule = typeof import('../physics/joltVehiclePhysics');
type RapierPhysicsModule = typeof import('../physics/rapierVehiclePhysics');
type AmmoPhysicsModule = typeof import('../physics/ammoVehiclePhysics');
type CannonPhysicsModule = typeof import('../physics/cannonVehiclePhysics');
import {
  type CarPhysicsEngineId,
  DEFAULT_CAR_PHYSICS_ENGINE,
  DEFAULT_ENGINE_NATIVE_PARAMS,
  type EngineNativeParams,
  normalizeEngineNativeParams,
} from '../physics/vehiclePhysicsEngine';
import {
  distToRoadXZ,
  driveSurfaceHeightAt,
  driveSurfaceHeightAtToRef,
  type DriveSurfaceSample,
  findNearestWaypointIdx,
  groundHeightAt,
  MAP_BOUNDS,
  TRACK_WAYPOINTS,
} from '../world/mapLayout';
import {
  buildHeadlightBeamMesh,
  buildHeadlightFlareMesh,
  FRONT_RADIUS,
  getHeadlightProfile,
  REAR_RADIUS,
  TAILLIGHT_BRAKE_EMISSIVE,
  TAILLIGHT_NORMAL_EMISSIVE,
  type VehicleHeadlightProfile,
} from './carRig';
import {
  CAR_SPECS,
  type CarControlFlags,
  type CarHandlingTuning,
  type CarInputState,
  type CarRig,
  type CarTelemetry,
  DEFAULT_HANDLING_TUNING,
  extractYawFromQuat,
  normalizeHandlingTuning,
  type VehicleSpec,
} from './vehicleSpecs';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function buildArcadeVehicleConfig(spec: VehicleSpec, isNpc: boolean): ArcadeVehicleConfig {
  if (isNpc) {
    return {
      drivetrain: 'awd',
      frontWeight: 0.52,
      centerHeight: 0.44,
      suspensionRestLength: 0.42,
      suspensionForce: 40000,
      suspensionDamping: 0.20,
      frontAntiRollForce: 13500,
      rearAntiRollForce: 13500,
      frontSideGrip: 1.15,
      rearSideGrip: 1.15,
      frontArea: 2.25,
      dragCoefficient: 0.30,
      frontDownforceCoeff: 0.16,
      rearDownforceCoeff: 0.24,
    };
  }
  switch (spec.id) {
    case 'porsche_911':
      return {
        drivetrain: 'rwd',
        frontWeight: 0.42,
        centerHeight: 0.46,
        suspensionRestLength: 0.39,
        suspensionForce: 42000,
        suspensionDamping: 0.20,
        frontAntiRollForce: 11500,
        rearAntiRollForce: 12500,
        frontSideGrip: 1.03,
        rearSideGrip: 1.04,
        frontArea: 2.02,
        dragCoefficient: 0.32,
        frontDownforceCoeff: 0.16,
        rearDownforceCoeff: 0.34,
      };
    case 'i30':
      return {
        drivetrain: 'fwd',
        frontWeight: 0.60,
        centerHeight: 0.50,
        suspensionRestLength: 0.41,
        suspensionForce: 36000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 10000,
        rearAntiRollForce: 12000,
        frontSideGrip: 1.01,
        rearSideGrip: 1.00,
        frontArea: 2.20,
        dragCoefficient: 0.32,
        frontDownforceCoeff: 0.08,
        rearDownforceCoeff: 0.14,
      };
    case 'baja_buggy':
      return {
        drivetrain: 'rwd',
        frontWeight: 0.43,
        centerHeight: 0.56,
        suspensionRestLength: 0.56,
        suspensionForce: 28000,
        suspensionDamping: 0.21,
        frontAntiRollForce: 6200,
        rearAntiRollForce: 7200,
        frontSideGrip: 1.02,
        rearSideGrip: 1.00,
        frontArea: 2.42,
        dragCoefficient: 0.41,
        frontDownforceCoeff: 0.05,
        rearDownforceCoeff: 0.12,
      };
    case 'urus':
      return {
        drivetrain: 'awd',
        frontWeight: 0.54,
        centerHeight: 0.54,
        suspensionRestLength: 0.45,
        suspensionForce: 46000,
        suspensionDamping: 0.21,
        frontAntiRollForce: 14500,
        rearAntiRollForce: 12500,
        frontSideGrip: 1.06,
        rearSideGrip: 1.04,
        frontArea: 2.62,
        dragCoefficient: 0.34,
        frontDownforceCoeff: 0.05,
        rearDownforceCoeff: 0.12,
      };
    case 'carro_rally':
      return {
        drivetrain: 'awd',
        frontWeight: 0.53,
        centerHeight: 0.48,
        suspensionRestLength: 0.43,
        suspensionForce: 38000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 11200,
        rearAntiRollForce: 10200,
        frontSideGrip: 1.04,
        rearSideGrip: 1.03,
        frontArea: 2.08,
        dragCoefficient: 0.33,
        frontDownforceCoeff: 0.12,
        rearDownforceCoeff: 0.28,
      };
    case 'challenger':
    default:
      return {
        drivetrain: 'rwd',
        frontWeight: 0.56,
        centerHeight: 0.52,
        suspensionRestLength: 0.44,
        suspensionForce: 34000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 9800,
        rearAntiRollForce: 7200,
        frontSideGrip: 1.00,
        rearSideGrip: 0.96,
        frontArea: 2.34,
        dragCoefficient: 0.36,
        frontDownforceCoeff: 0.05,
        rearDownforceCoeff: 0.10,
      };
  }
}

function createArcadeRaycastVehicle(spec: VehicleSpec, isNpc: boolean): ArcadeRaycastVehicle {
  const cfg = buildArcadeVehicleConfig(spec, isNpc);
  const vehicle = new ArcadeRaycastVehicle(cfg);
  const makeWheel = (x: number, z: number, radius: number, isFront: boolean) =>
    new ArcadeRaycastWheel({
      positionLocal: new Vector3(x, 0, z),
      suspensionRestLength: cfg.suspensionRestLength,
      suspensionForce: cfg.suspensionForce,
      suspensionDamping: cfg.suspensionDamping,
      sideForce: isFront ? 42 : 40,
      sideForcePositionRatio: 0.1,
      radius,
      isFront,
    });
  vehicle.addWheel(makeWheel(spec.frontHalfTrack, spec.frontTireZ, spec.frontRadius, true));
  vehicle.addWheel(makeWheel(-spec.frontHalfTrack, spec.frontTireZ, spec.frontRadius, true));
  vehicle.addWheel(makeWheel(spec.rearHalfTrack, spec.rearTireZ, spec.rearRadius, false));
  vehicle.addWheel(makeWheel(-spec.rearHalfTrack, spec.rearTireZ, spec.rearRadius, false));
  vehicle.addAntiRollAxle({ wheelA: 0, wheelB: 1, force: cfg.frontAntiRollForce });
  vehicle.addAntiRollAxle({ wheelA: 2, wheelB: 3, force: cfg.rearAntiRollForce });
  return vehicle;
}

const _tmpVel = new Vector3();
const _tmpFwd = new Vector3();
const _tmpLinVel = new Vector3();
const _tmpAngVel = new Vector3();
const _tmpSurfSample: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sFL: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sFR: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sRL: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sRR: DriveSurfaceSample = { y: 0, curbFactor: 0 };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Deterministic procedural asphalt micro-roughness (wavelengths ~2-4 m, sum in [-1, 1]).
 * Used only by the visual/suspension/camera path (never by grip or physics ground sampling),
 * so the car and wheels tremble subtly at speed without destabilising handling.
 */
function roadMicroBumpAt(wx: number, wz: number): number {
  return (
    Math.sin(wx * 2.31 + wz * 1.17 + 0.7) * 0.44 +
    Math.sin(wx * -1.67 + wz * 2.53 + 2.1) * 0.33 +
    Math.sin(wx * 3.85 - wz * 3.31 + 4.2) * 0.23
  );
}

export interface ChallengerControllerOptions {
  enableHeadlightSpots?: boolean;
  initialX?: number;
  initialZ?: number;
  physPrefix?: string;
}

export class ChallengerMechanicsController {
  public readonly spec: VehicleSpec;
  public rig: CarRig;
  public physNode: TransformNode;
  public physBody: PhysicsBody;

  public pos = new Vector3(0, groundHeightAt(0, 0), 0);
  public yaw = 0; // radians, 0 = facing +Z
  public speed = 0; // m/s signed (+ forward, - reverse)
  public latVel = 0; // m/s along local +X (left axis)
  public slipAngleRad = 0; // signed slip angle (>0 when tail swings right)
  public yawRate = 0; // current yaw rate (rad/s)
  public steer = 0; // -1..1 speed-sensitive smoothed
  public rpm = 840;
  public gear = 1; // 1..6, 0 = N, -1 = R

  private doorAnim = 0;
  private pitchRad = 0;
  private rollRad = 0;
  public slipRatio = 0;
  public slopePitchRad = 0;
  public slopeRollRad = 0;
  private heaveY = groundHeightAt(0, 0);
  private prevGroundY = groundHeightAt(0, 0);
  private smoothVy = 0;
  private prevSpeed = 0;
  private smoothLongAccel = 0;
  private smoothLatAccel = 0;
  private smoothBrake = 0;
  private prevSteer = 0;
  private flickYawBoost = 0;
  private shiftDipTimer = 0;
  private revMatchTimer = 0;
  private autoShiftCooldown = 0;
  private lastGear = 1;
  private curbBlend = 0;
  private offRoadBlend = 0;
  public wheelspinSlip = 0;
  /** Per-axle tire work (0..1) used for wheel visuals, smoke, skid marks and tire audio. */
  public wheelSlipFront = 0;
  public wheelSlipRear = 0;
  public brakeLock = 0;
  /** Signed visual wheel angular velocity (rad/s) after lock/spin/ABS treatment. */
  public readonly wheelVisualOmega: [number, number, number, number] = [0, 0, 0, 0];
  private visualSteer = 0;
  private wheelAngleFront = 0;
  private wheelAngleRear = 0;
  private elapsed = 0;
  private suspOffsets: [number, number, number, number] = [0, 0, 0, 0];

  private readonly isPlayerHeadlights: boolean;
  private readonly headlightProfile: VehicleHeadlightProfile;
  private nightFactor = 0;
  private forwardObstacleDist = 132;
  private leftSpotLight: SpotLight | null = null;
  private rightSpotLight: SpotLight | null = null;
  private headlightFlareMesh: Mesh | null = null;
  private headlightFlareMat: ShaderMaterial | null = null;
  private headlightBeamMesh: Mesh | null = null;
  private headlightBeamMat: ShaderMaterial | null = null;
  private readonly initialX: number;
  private readonly initialZ: number;
  private impactCooldown = 0;
  private sparkCooldown = 0;
  private wallGrazeCooldown = 0;
  private wallScrapeIntensity = 0;
  private trackWpHint = 0;
  private lastCommandedVx = 0;
  private lastCommandedVz = 0;
  private lastCommandedYaw = 0;
  private hasPrevCommand = false;
  private pendingImpactSpeed = 0;
  private pendingImpactScrape = 0;
  public pendingCameraImpact = 0;
  public pendingCameraImpactSide = 0;
  public readonly pendingSpark: CollisionSparkEvent = {
    active: false,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    normalX: 0,
    normalZ: 0,
    carVx: 0,
    carVz: 0,
    deltaV: 0,
    scrapeFactor: 0,
  };
  private needsPreStepSync = false;
  private impactPitchJolt = 0;
  private impactRollJolt = 0;
  private prevWheelCurb: [number, number, number, number] = [0, 0, 0, 0];
  private handlingTuning: CarHandlingTuning = { ...DEFAULT_HANDLING_TUNING };
  private nativePhysicsParams: EngineNativeParams = { ...DEFAULT_ENGINE_NATIVE_PARAMS };
  private readonly isNpcController: boolean;
  private readonly drivetrain: 'rwd' | 'fwd' | 'awd';
  private readonly arcadeVehicle: ArcadeRaycastVehicle;
  private activePhysicsEngine: CarPhysicsEngineId = DEFAULT_CAR_PHYSICS_ENGINE;
  private joltVehicle: JoltVehiclePhysics | null = null;
  private rapierVehicle: RapierVehiclePhysics | null = null;
  private ammoVehicle: AmmoVehiclePhysics | null = null;
  private cannonVehicle: CannonVehiclePhysics | null = null;
  private joltInitPending = false;
  private rapierInitPending = false;
  private ammoInitPending = false;
  private externalPitchRad = 0;
  private externalRollRad = 0;
  private externalUseFullQuat = false;
  private readonly externalFullQuat: [number, number, number, number] = [0, 0, 0, 1];
  private externalBodyOffsetY = 0;
  private externalBodyHeightAboveGround = 0.78;
  private externalBodyCenterLocalY = 0.78;
  private externalIsFlipped = false;
  private externalIsAirborne = false;
  private externalCanRightCar = false;
  private externalBodyScrape = 0;
  private externalBodyImpactSpeed = 0;
  private readonly externalScrapeContact = { x: 0, y: 0, z: 0, vx: 0, vz: 0 };
  private externalIsBurnoutOrDonut = false;
  private externalTireHeatRear = 0;
  private externalTireHeatFront = 0;
  private externalCurbRumble = 0;
  private externalActiveRpm: number | null = null;
  private externalUsingEngine = false;
  private disposed = false;
  private wheelOmega: [number, number, number, number] = [0, 0, 0, 0];
  private wheelTravelM: [number, number, number, number] = [0, 0, 0, 0];
  private heaveOffset = 0;
  private cachedCornerGround: {
    gFL: number;
    gFR: number;
    gRL: number;
    gRR: number;
    cFL: number;
    cFR: number;
    cRL: number;
    cRR: number;
    avgGroundY: number;
    slopePitch: number;
    slopeRoll: number;
  } = {
    gFL: 0,
    gFR: 0,
    gRL: 0,
    gRR: 0,
    cFL: 0,
    cFR: 0,
    cRL: 0,
    cRR: 0,
    avgGroundY: 0,
    slopePitch: 0,
    slopeRoll: 0,
  };
  private hasSampledCornersThisStep = false;
  private readonly telemetryBuf: CarTelemetry = {
    speedKmh: 0,
    rpm: 840,
    gear: 1,
    gearLabel: 'P',
    steerDeg: 0,
    pitchDeg: 0,
    rollDeg: 0,
    suspTravelMm: [0, 0, 0, 0],
    isBraking: false,
    throttle: 0,
    brake: 0,
    posX: 0,
    posZ: 0,
    yawRad: 0,
    impactSpeed: 0,
    impactLateralScrape: 0,
    lap: 1,
    totalLaps: 3,
    position: 1,
    totalRacers: 5,
    lapTimeMs: 0,
    bestLapMs: null,
    totalRaceMs: 0,
    racePhase: 'ready',
    countdownLights: 0,
    raceStarted: false,
    raceFinished: false,
    isVictory: false,
    latAccel: 0,
    npcDots: [],
    standings: [],
    isFlipped: false,
    canRightCar: false,
  };

  constructor(
    rig: CarRig,
    scene: Scene,
    isSoftwareGl: boolean,
    spec: VehicleSpec = CAR_SPECS.challenger,
    options: ChallengerControllerOptions = {},
  ) {
    this.spec = spec;
    this.rig = rig;
    this.initialX = options.initialX ?? 0;
    this.initialZ = options.initialZ ?? 0;
    const physPrefix = options.physPrefix ?? 'player_';
    this.isNpcController = physPrefix.startsWith('npc') || spec.peakLatAccel.sport > 40;
    this.drivetrain =
      spec.id === 'i30'
        ? 'fwd'
        : spec.id === 'baja_buggy' || spec.id === 'urus' || spec.id === 'carro_rally'
          ? 'awd'
          : 'rwd';
    this.arcadeVehicle = createArcadeRaycastVehicle(spec, this.isNpcController);
    const enableHeadlightSpots = options.enableHeadlightSpots ?? true;
    const startY = driveSurfaceHeightAt(this.initialX, this.initialZ).y;
    this.pos.set(this.initialX, startY, this.initialZ);
    this.heaveY = startY;
    this.prevGroundY = startY;
    this.smoothVy = 0;

    // Dedicated Havok Dynamic Rigid Body node
    this.physNode = new TransformNode(`${physPrefix}phys_${spec.id}`, scene);
    this.physNode.position.set(this.initialX, startY, this.initialZ);
    this.physNode.rotationQuaternion = Quaternion.Identity();

    const [bx, by, bz] = spec.physBoxSize;
    const [cmX, cmY, cmZ] = spec.centerOfMassOffset;
    this.physBody = new PhysicsBody(this.physNode, PhysicsMotionType.DYNAMIC, false, scene);
    const carShape = new PhysicsShapeBox(
      new Vector3(0, 0.56 + spec.rideHeight, 0),
      Quaternion.Identity(),
      new Vector3(bx, by, bz),
      scene,
    );
    carShape.material = { restitution: 0.12, friction: 0.03 };
    this.physBody.shape = carShape;
    this.physBody.setMassProperties({
      mass: spec.mass,
      centerOfMass: new Vector3(cmX, cmY, cmZ),
      // Infinite pitch/roll inertia so Havok never flips the car, only yaws on impacts
      inertia: new Vector3(1e9, spec.yawInertia, 1e9),
    });
    this.physBody.setGravityFactor(0);
    this.physBody.setLinearDamping(0);
    this.physBody.setAngularDamping(2.0);
    this.physBody.disablePreStep = true;

    this.isPlayerHeadlights = enableHeadlightSpots;
    this.headlightProfile = getHeadlightProfile(spec.id);

    if (!isSoftwareGl) {
      // 1. Optical starburst lens flares anchored to exact pods
      const lightParent = rig.bodyShell ?? rig.root;
      const flare = buildHeadlightFlareMesh(
        `${physPrefix}headlightFlare`,
        scene,
        this.headlightProfile,
      );
      flare.mesh.parent = lightParent;
      flare.mesh.position.set(0, 0, 0);
      flare.mesh.rotationQuaternion = Quaternion.Identity();
      this.headlightFlareMesh = flare.mesh;
      this.headlightFlareMat = flare.mat;

      // 2. Real dynamic dual SpotLights illuminating road, guardrails, terrain, props & NPCs straight ahead
      if (enableHeadlightSpots) {
        const beam = buildHeadlightBeamMesh(
          `${physPrefix}headlightBeam`,
          scene,
          spec.headlightPos,
          this.headlightProfile.spotHex,
        );
        beam.mesh.parent = lightParent;
        beam.mesh.position.set(0, 0, 0);
        beam.mesh.rotationQuaternion = Quaternion.Identity();
        this.headlightBeamMesh = beam.mesh;
        this.headlightBeamMat = beam.mat;

        const spotCol = Color3.FromHexString(this.headlightProfile.spotHex).toLinearSpace();
        const [hx, hy, hz] = spec.headlightPos;
        const spotY = hy + 0.05;
        const spotZ = hz + 0.30;
        const carOwnMeshes = rig.root.getChildMeshes(false);
        const makeSpot = (sideName: string, sideSign: number) => {
          const spot = new SpotLight(
            `${physPrefix}headlightSpot_${sideName}`,
            new Vector3(sideSign * hx, spotY, spotZ),
            new Vector3(sideSign * 0.010, -0.105, 1.0).normalize(),
            1.28,
            2.2,
            scene,
          );
          spot.parent = lightParent;
          spot.falloffType = Light.FALLOFF_STANDARD;
          spot.range = 132;
          spot.diffuse = spotCol.clone();
          spot.specular = spotCol.clone();
          spot.intensity = 0;
          spot.renderPriority = 8;
          spot.excludedMeshes = carOwnMeshes;
          // Keep always enabled (intensity=0 when off) so dusk toggles never recompile or reorder shaders.
          spot.setEnabled(true);
          return spot;
        };
        this.leftSpotLight = makeSpot('L', -1);
        this.rightSpotLight = makeSpot('R', 1);
        scene.requireLightSorting = true;
        scene.sortLightsByPriority();
        for (const m of scene.meshes) {
          const resync = (m as unknown as { _resyncLightSources?: () => void })._resyncLightSources;
          if (typeof resync === 'function') {
            resync.call(m);
          }
        }
      }
    }
  }

  public setNightFactor(nightFactor: number) {
    this.nightFactor = clamp(nightFactor, 0, 1);
  }

  public setForwardObstacleDistance(dist: number) {
    this.forwardObstacleDist = Math.max(2.5, dist);
  }

  public setPhysicsEngine(engineId: CarPhysicsEngineId): void {
    if (this.disposed) return;
    if (
      this.activePhysicsEngine === engineId &&
      ((engineId === 'jolt' && this.joltVehicle) ||
        (engineId === 'rapier' && this.rapierVehicle) ||
        (engineId === 'ammo' && this.ammoVehicle) ||
        (engineId === 'cannon' && this.cannonVehicle) ||
        engineId === 'arcade')
    ) {
      return;
    }
    this.activePhysicsEngine = engineId;
    this.disposeInactiveEngines(engineId);
    if (engineId === 'jolt') {
      if (!this.joltInitPending) {
        this.joltInitPending = true;
        void import('../physics/joltVehiclePhysics')
          .then(async (mod) => {
            const J = mod.getJoltModule() ?? (await mod.ensureJoltReady());
            return { mod, J };
          })
          .then(({ mod, J }) => {
            this.joltInitPending = false;
            if (this.disposed || this.activePhysicsEngine !== 'jolt') return;
            this.createAndSyncJolt(mod, J);
          })
          .catch(() => {
            this.joltInitPending = false;
          });
      }
    } else if (engineId === 'rapier') {
      if (!this.rapierInitPending) {
        this.rapierInitPending = true;
        void import('../physics/rapierVehiclePhysics')
          .then(async (mod) => {
            const R = mod.getRapierModule() ?? (await mod.ensureRapierReady());
            return { mod, R };
          })
          .then(({ mod, R }) => {
            this.rapierInitPending = false;
            if (this.disposed || this.activePhysicsEngine !== 'rapier') return;
            this.createAndSyncRapier(mod, R);
          })
          .catch(() => {
            this.rapierInitPending = false;
          });
      }
    } else if (engineId === 'ammo') {
      if (!this.ammoInitPending) {
        this.ammoInitPending = true;
        void import('../physics/ammoVehiclePhysics')
          .then(async (mod) => {
            const A = mod.getAmmoModule() ?? (await mod.ensureAmmoReady());
            return { mod, A };
          })
          .then(({ mod, A }) => {
            this.ammoInitPending = false;
            if (this.disposed || this.activePhysicsEngine !== 'ammo') return;
            this.createAndSyncAmmo(mod, A);
          })
          .catch(() => {
            this.ammoInitPending = false;
          });
      }
    } else if (engineId === 'cannon') {
      // Pure JS/TS engine: zero WASM load latency, activates immediately.
      void import('../physics/cannonVehiclePhysics')
        .then((mod) => {
          if (this.disposed || this.activePhysicsEngine !== 'cannon') return;
          this.createAndSyncCannon(mod);
        })
        .catch(() => {
          /* engine unavailable: stays on arcade fallback */
        });
    } else {
      // Switching to Arcade/Havok: transfer only instantaneous pose/velocity snapshot once.
      this.externalUsingEngine = false;
      this.externalActiveRpm = null;
      this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
    }
  }

  public getPhysicsEngine(): CarPhysicsEngineId {
    return this.activePhysicsEngine;
  }

  private disposeInactiveEngines(keep: CarPhysicsEngineId): void {
    if (keep !== 'jolt' && this.joltVehicle) {
      this.joltVehicle.dispose();
      this.joltVehicle = null;
    }
    if (keep !== 'rapier' && this.rapierVehicle) {
      this.rapierVehicle.dispose();
      this.rapierVehicle = null;
    }
    if (keep !== 'rapier') {
      this.externalUseFullQuat = false;
      this.externalBodyOffsetY = 0;
      this.externalIsFlipped = false;
      this.externalIsAirborne = false;
      this.externalCanRightCar = false;
      this.externalBodyScrape = 0;
      this.externalBodyImpactSpeed = 0;
      this.externalIsBurnoutOrDonut = false;
      this.externalTireHeatRear = 0;
      this.externalTireHeatFront = 0;
      this.externalCurbRumble = 0;
    }
    if (keep !== 'ammo' && this.ammoVehicle) {
      this.ammoVehicle.dispose();
      this.ammoVehicle = null;
    }
    if (keep !== 'cannon' && this.cannonVehicle) {
      this.cannonVehicle.dispose();
      this.cannonVehicle = null;
    }
  }

  private createAndSyncJolt(
    mod: JoltPhysicsModule,
    J: NonNullable<ReturnType<JoltPhysicsModule['getJoltModule']>>,
  ): void {
    if (this.disposed) return;
    if (!this.joltVehicle) {
      try {
        this.joltVehicle = new mod.JoltVehiclePhysics(J, this.spec, this.isNpcController);
      } catch (err) {
        console.error('Failed to create JoltVehiclePhysics:', err);
        this.joltVehicle = null;
        this.externalUsingEngine = false;
        return;
      }
    }
    const groundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    this.joltVehicle.syncPoseAndVelocity(
      this.pos.x,
      groundY,
      this.pos.z,
      this.yaw,
      this.speed,
      this.latVel,
      this.yawRate,
    );
    this.externalPitchRad = this.pitchRad;
    this.externalRollRad = this.rollRad;
    this.externalUsingEngine = true;
  }

  private createAndSyncRapier(
    mod: RapierPhysicsModule,
    R: NonNullable<ReturnType<RapierPhysicsModule['getRapierModule']>>,
  ): void {
    if (this.disposed) return;
    if (!this.rapierVehicle) {
      try {
        this.rapierVehicle = new mod.RapierVehiclePhysics(R, this.spec, this.isNpcController);
      } catch (err) {
        console.error('Failed to create RapierVehiclePhysics:', err);
        this.rapierVehicle = null;
        this.externalUsingEngine = false;
        return;
      }
    }
    const groundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    this.rapierVehicle.syncPoseAndVelocity(
      this.pos.x,
      groundY,
      this.pos.z,
      this.yaw,
      this.speed,
      this.latVel,
      this.yawRate,
    );
    this.externalPitchRad = this.pitchRad;
    this.externalRollRad = this.rollRad;
    this.externalUsingEngine = true;
  }

  private createAndSyncAmmo(
    mod: AmmoPhysicsModule,
    A: NonNullable<ReturnType<AmmoPhysicsModule['getAmmoModule']>>,
  ): void {
    if (this.disposed) return;
    if (!this.ammoVehicle) {
      try {
        this.ammoVehicle = new mod.AmmoVehiclePhysics(A, this.spec, this.isNpcController);
      } catch (err) {
        console.error('Failed to create AmmoVehiclePhysics:', err);
        this.ammoVehicle = null;
        this.externalUsingEngine = false;
        return;
      }
    }
    const groundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    this.ammoVehicle.syncPoseAndVelocity(
      this.pos.x,
      groundY,
      this.pos.z,
      this.yaw,
      this.speed,
      this.latVel,
      this.yawRate,
    );
    this.externalPitchRad = this.pitchRad;
    this.externalRollRad = this.rollRad;
    this.externalUsingEngine = true;
  }

  private createAndSyncCannon(mod: CannonPhysicsModule): void {
    if (this.disposed) return;
    if (!this.cannonVehicle) {
      try {
        this.cannonVehicle = new mod.CannonVehiclePhysics(this.spec, this.isNpcController);
      } catch (err) {
        console.error('Failed to create CannonVehiclePhysics:', err);
        this.cannonVehicle = null;
        this.externalUsingEngine = false;
        return;
      }
    }
    const groundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    this.cannonVehicle.syncPoseAndVelocity(
      this.pos.x,
      groundY,
      this.pos.z,
      this.yaw,
      this.speed,
      this.latVel,
      this.yawRate,
    );
    this.externalPitchRad = this.pitchRad;
    this.externalRollRad = this.rollRad;
    this.externalUsingEngine = true;
  }

  public dispose() {
    this.disposed = true;
    this.joltVehicle?.dispose();
    this.joltVehicle = null;
    this.rapierVehicle?.dispose();
    this.rapierVehicle = null;
    this.ammoVehicle?.dispose();
    this.ammoVehicle = null;
    this.cannonVehicle?.dispose();
    this.cannonVehicle = null;
    this.leftSpotLight?.dispose();
    this.leftSpotLight = null;
    this.rightSpotLight?.dispose();
    this.rightSpotLight = null;
    this.headlightFlareMesh?.dispose();
    this.headlightFlareMesh = null;
    this.headlightFlareMat?.dispose();
    this.headlightFlareMat = null;
    this.headlightBeamMesh?.dispose();
    this.headlightBeamMesh = null;
    this.headlightBeamMat?.dispose();
    this.headlightBeamMat = null;
    this.physBody.shape?.dispose();
    this.physBody.dispose();
    this.physNode.dispose();
    this.rig.root.dispose(false, false);
  }

  public resetPosition(x = this.initialX, z = this.initialZ, yaw = 0) {
    const startY = driveSurfaceHeightAt(x, z).y;
    this.pos.set(x, startY, z);
    this.yaw = yaw;
    this.speed = 0;
    this.latVel = 0;
    this.slipAngleRad = 0;
    this.yawRate = 0;
    this.prevSpeed = 0;
    this.smoothLongAccel = 0;
    this.smoothLatAccel = 0;
    this.smoothBrake = 0;
    this.prevSteer = 0;
    this.flickYawBoost = 0;
    this.shiftDipTimer = 0;
    this.revMatchTimer = 0;
    this.autoShiftCooldown = 0;
    this.lastGear = 1;
    this.curbBlend = 0;
    this.offRoadBlend = 0;
    this.wheelspinSlip = 0;
    this.slipRatio = 0;
    this.wheelSlipFront = 0;
    this.wheelSlipRear = 0;
    this.brakeLock = 0;
    this.wheelVisualOmega[0] = 0;
    this.wheelVisualOmega[1] = 0;
    this.wheelVisualOmega[2] = 0;
    this.wheelVisualOmega[3] = 0;
    this.steer = 0;
    this.visualSteer = 0;
    this.gear = 1;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.slopePitchRad = 0;
    this.slopeRollRad = 0;
    this.heaveY = startY;
    this.prevGroundY = startY;
    this.smoothVy = 0;
    this.hasPrevCommand = false;
    this.lastCommandedVx = 0;
    this.lastCommandedVz = 0;
    this.lastCommandedYaw = 0;
    this.wallGrazeCooldown = 0;
    this.wallScrapeIntensity = 0;
    this.trackWpHint = 0;
    this.pendingImpactSpeed = 0;
    this.pendingImpactScrape = 0;
    this.pendingCameraImpact = 0;
    this.pendingCameraImpactSide = 0;
    this.pendingSpark.active = false;
    this.sparkCooldown = 0;
    this.impactPitchJolt = 0;
    this.impactRollJolt = 0;
    this.prevWheelCurb = [0, 0, 0, 0];
    this.suspOffsets = [0, 0, 0, 0];
    if (this.rig.suspFL) this.rig.suspFL.rotation.z = 0;
    if (this.rig.suspFR) this.rig.suspFR.rotation.z = 0;
    if (this.rig.suspRL) this.rig.suspRL.rotation.z = 0;
    if (this.rig.suspRR) this.rig.suspRR.rotation.z = 0;
    if (this.rig.bodyShell) {
      const staticPitchRad =
        this.spec.id === 'challenger'
          ? -0.015
          : this.spec.id === 'baja_buggy'
            ? 0.004
            : this.spec.id === 'porsche_911'
              ? -0.006
              : this.spec.id === 'urus'
                ? -0.004
                : -0.008;
      const staticBodyLiftY =
        this.spec.id === 'challenger'
          ? 0.021
          : this.spec.id === 'baja_buggy'
            ? 0.0
            : this.spec.id === 'porsche_911'
              ? 0.008
              : this.spec.id === 'urus'
                ? 0.010
                : 0.011;
      this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY;
      this.rig.bodyShell.rotation.x = staticPitchRad;
    }

    this.physBody.disablePreStep = false;
    this.needsPreStepSync = true;
    this.physNode.position.set(x, startY, z);
    if (this.physNode.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.physNode.rotationQuaternion);
    }
    this.physBody.setLinearVelocity(Vector3.Zero());
    this.physBody.setAngularVelocity(Vector3.Zero());
    this.arcadeVehicle.reset();
    this.joltVehicle?.reset(x, startY, z, yaw);
    this.rapierVehicle?.reset(x, startY, z, yaw);
    this.ammoVehicle?.reset(x, startY, z, yaw);
    this.cannonVehicle?.reset(x, startY, z, yaw);
    this.externalPitchRad = 0;
    this.externalRollRad = 0;
    this.externalUseFullQuat = false;
    this.externalBodyOffsetY = 0;
    this.externalIsFlipped = false;
    this.externalIsAirborne = false;
    this.externalCanRightCar = false;
    this.externalBodyScrape = 0;
    this.externalBodyImpactSpeed = 0;
    this.externalIsBurnoutOrDonut = false;
    this.externalTireHeatRear = 0;
    this.externalTireHeatFront = 0;
    this.externalCurbRumble = 0;
    this.externalFullQuat[0] = 0;
    this.externalFullQuat[1] = Math.sin(yaw * 0.5);
    this.externalFullQuat[2] = 0;
    this.externalFullQuat[3] = Math.cos(yaw * 0.5);
    this.externalActiveRpm = null;
    this.wheelOmega = [0, 0, 0, 0];
    this.wheelTravelM = [0, 0, 0, 0];
    this.heaveOffset = 0;
    this.hasSampledCornersThisStep = false;
  }

  /** Apply an immediate world-space velocity & spin impulse (used when Rapier collides rigidly with another car). */
  public applyExternalImpulse(dvx: number, dvz: number, dYawRate: number): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const dFwd = dvx * sinY + dvz * cosY;
    const dLat = dvx * cosY - dvz * sinY;
    this.speed = clamp(this.speed + dFwd, -24, 95);
    this.latVel = clamp(this.latVel + dLat, -36, 36);
    this.yawRate = clamp(this.yawRate + dYawRate, -6.5, 6.5);
    const impStrength = Math.min(1.5, Math.hypot(dvx, dvz) * 0.14);
    this.impactPitchJolt = clamp(this.impactPitchJolt + Math.sign(dFwd || 1) * impStrength * 0.028, -0.06, 0.06);
    this.impactRollJolt = clamp(this.impactRollJolt + Math.sign(dLat || 1) * impStrength * 0.032, -0.06, 0.06);
    const vx = sinY * this.speed + cosY * this.latVel;
    const vz = cosY * this.speed - sinY * this.latVel;
    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    _tmpLinVel.set(vx, 0, vz);
    _tmpAngVel.set(0, this.yawRate, 0);
    this.physBody.setLinearVelocity(_tmpLinVel);
    this.physBody.setAngularVelocity(_tmpAngVel);
    if (this.activePhysicsEngine === 'arcade') {
      this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
    }
  }

  public syncExternalPose(x: number, z: number, yaw: number, speedScale = 0.85) {
    const y = driveSurfaceHeightAt(x, z).y;
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.speed *= speedScale;
    this.latVel *= 0.4;
    if (this.activePhysicsEngine === 'jolt' && this.joltVehicle) {
      this.joltVehicle.syncPoseAndVelocity(x, y, z, yaw, this.speed, this.latVel, this.yawRate);
    } else if (this.activePhysicsEngine === 'rapier' && this.rapierVehicle) {
      this.rapierVehicle.syncPoseAndVelocity(x, y, z, yaw, this.speed, this.latVel, this.yawRate);
    } else if (this.activePhysicsEngine === 'ammo' && this.ammoVehicle) {
      this.ammoVehicle.syncPoseAndVelocity(x, y, z, yaw, this.speed, this.latVel, this.yawRate);
    } else if (this.activePhysicsEngine === 'cannon' && this.cannonVehicle) {
      this.cannonVehicle.syncPoseAndVelocity(x, y, z, yaw, this.speed, this.latVel, this.yawRate);
    } else {
      this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
    }
    this.hasSampledCornersThisStep = false;
    this.physBody.disablePreStep = false;
    this.needsPreStepSync = true;
    this.physNode.position.set(x, y, z);
    if (this.physNode.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.physNode.rotationQuaternion);
    }
  }

  public getCommandedVelocity(): { vx: number; vz: number } {
    return { vx: this.lastCommandedVx, vz: this.lastCommandedVz };
  }

  /**
   * Applies realistic mild deceleration, lateral deflection, and suspension jolt
   * when breaking through roadside poles, bollards, or stakes.
   */
  public applyPropImpact(
    speedFactor: number,
    flatLossMs: number,
    lateralOffsetNorm: number,
    joltStrength: number,
  ) {
    const absSpd = Math.abs(this.speed);
    if (absSpd > 0.25) {
      const sign = Math.sign(this.speed);
      const reduced = Math.max(absSpd > 1.2 ? 0.85 : 0, absSpd * speedFactor - flatLossMs);
      this.speed = sign * reduced;
    }

    const sideDir = Math.abs(lateralOffsetNorm) > 0.08 ? Math.sign(lateralOffsetNorm) : 0;
    this.latVel += sideDir * joltStrength * 0.45;
    this.impactPitchJolt = clamp(
      this.impactPitchJolt + Math.sign(this.speed || 1) * joltStrength * 0.024,
      -0.048,
      0.048,
    );
    this.impactRollJolt = clamp(
      this.impactRollJolt + sideDir * joltStrength * 0.02,
      -0.04,
      0.04,
    );

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const vx = sinY * this.speed + cosY * this.latVel;
    const vz = cosY * this.speed - sinY * this.latVel;
    if (this.activePhysicsEngine === 'jolt' && this.joltVehicle) {
      this.joltVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate, this.yaw);
    } else if (this.activePhysicsEngine === 'rapier' && this.rapierVehicle) {
      this.rapierVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate, this.yaw);
    } else if (this.activePhysicsEngine === 'ammo' && this.ammoVehicle) {
      this.ammoVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate, this.yaw);
    } else if (this.activePhysicsEngine === 'cannon' && this.cannonVehicle) {
      this.cannonVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate, this.yaw);
    } else {
      this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
    }
    const targetGroundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    const vy = clamp((targetGroundY - this.physNode.position.y) * 18.0, -12, 12);
    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    _tmpLinVel.set(vx, vy, vz);
    this.physBody.setLinearVelocity(_tmpLinVel);
  }

  public shiftUp() {
    if (this.gear < this.spec.gearMaxSpeeds.length) {
      this.gear += 1;
    }
  }

  public shiftDown() {
    if (this.gear > 0) {
      this.gear -= 1;
    } else if (this.gear === 0 && this.speed < 2.2) {
      this.gear = -1;
    }
  }

  public isVehicleRolloverActive(): boolean {
    return this.activePhysicsEngine === 'rapier' && this.externalUseFullQuat;
  }

  public isVehicleFlipped(): boolean {
    return this.activePhysicsEngine === 'rapier' && this.externalIsFlipped;
  }

  public isVehicleAirborne(): boolean {
    return this.activePhysicsEngine === 'rapier' && this.externalIsAirborne;
  }

  public canRightVehicle(): boolean {
    return this.activePhysicsEngine === 'rapier' && this.externalCanRightCar;
  }

  public get bodyScrape(): number {
    return this.activePhysicsEngine === 'rapier' ? this.externalBodyScrape : 0;
  }

  public get bodyScrapeContact(): { x: number; y: number; z: number; vx: number; vz: number } {
    return this.externalScrapeContact;
  }

  public get bodyImpactSpeed(): number {
    return this.activePhysicsEngine === 'rapier' ? this.externalBodyImpactSpeed : 0;
  }

  public get tireHeatRear(): number {
    return this.activePhysicsEngine === 'rapier' ? this.externalTireHeatRear : 0;
  }

  public get tireHeatFront(): number {
    return this.activePhysicsEngine === 'rapier' ? this.externalTireHeatFront : 0;
  }

  public get curbRumble(): number {
    return this.activePhysicsEngine === 'rapier' ? this.externalCurbRumble : 0;
  }

  /** Instant upright recovery in place for Rapier vehicles (no-op on other engines). */
  public rightVehicle(): boolean {
    if (this.activePhysicsEngine !== 'rapier' || !this.rapierVehicle || this.disposed) {
      return false;
    }
    const groundY = driveSurfaceHeightAt(this.pos.x, this.pos.z).y;
    const horizSpd = Math.hypot(this.externalScrapeContact.vx, this.externalScrapeContact.vz);
    const keepYaw = horizSpd > 2.5
      ? Math.atan2(this.externalScrapeContact.vx, this.externalScrapeContact.vz)
      : this.yaw;
    this.rapierVehicle.rightNow(this.pos.x, groundY, this.pos.z, keepYaw);
    this.yaw = keepYaw;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.externalPitchRad = 0;
    this.externalRollRad = 0;
    this.externalUseFullQuat = false;
    this.externalIsFlipped = false;
    this.externalCanRightCar = false;
    this.externalBodyScrape = 0;
    this.externalBodyImpactSpeed = 0;
    this.externalBodyOffsetY = 0;
    this.externalFullQuat[0] = 0;
    this.externalFullQuat[1] = Math.sin(keepYaw * 0.5);
    this.externalFullQuat[2] = 0;
    this.externalFullQuat[3] = Math.cos(keepYaw * 0.5);
    this.pendingCameraImpact = Math.max(this.pendingCameraImpact, 0.22);
    return true;
  }

  public getBodyHeightAboveGround(): number {
    return this.externalBodyHeightAboveGround;
  }

  public get surfaceCurb(): number {
    return this.curbBlend;
  }

  /** Visual chassis lean (rad) applied to BodyShell this frame: +pitch = nose down, +roll = top toward right. */
  public get visualPitchRad(): number {
    return this.pitchRad;
  }

  public get visualRollRad(): number {
    return this.rollRad;
  }

  /** Absolute world ground height sampled under each tire patch [FL, FR, RL, RR] this frame. */
  public getWheelGroundHeights(): [number, number, number, number] {
    const cg = this.cachedCornerGround;
    return [cg.gFL, cg.gFR, cg.gRL, cg.gRR];
  }

  public get surfaceOffRoad(): number {
    return this.offRoadBlend;
  }

  public get wallScrape(): number {
    return this.wallScrapeIntensity;
  }

  public get smoothedLongAccel(): number {
    return this.smoothLongAccel;
  }

  public setHandlingTuning(next: Partial<CarHandlingTuning>) {
    this.handlingTuning = normalizeHandlingTuning({ ...this.handlingTuning, ...next });
  }

  public getHandlingTuning(): CarHandlingTuning {
    return { ...this.handlingTuning };
  }

  public setEngineNativeParams(next: Partial<EngineNativeParams>) {
    this.nativePhysicsParams = normalizeEngineNativeParams({
      ...this.nativePhysicsParams,
      ...next,
    });
  }

  public getEngineNativeParams(): EngineNativeParams {
    return { ...this.nativePhysicsParams };
  }

  private sampleCornerGrounds(px: number, pz: number, sinY: number, cosY: number) {
    const frontHalfTrack = this.spec.frontHalfTrack;
    const rearHalfTrack = this.spec.rearHalfTrack;
    const effectiveTrackWidth = frontHalfTrack + rearHalfTrack;
    const wheelbase = this.spec.wheelbase;

    const sampleTirePatchInto = (
      lx: number,
      lz: number,
      halfTireW: number,
      out: DriveSurfaceSample,
    ): DriveSurfaceSample => {
      const sign = lx >= 0 ? 1 : -1;
      let bestY = -Infinity;
      let maxCurb = 0;

      for (let i = 0; i < 3; i++) {
        const latOff = i === 0 ? 0 : i === 1 ? sign * halfTireW * 0.78 : -sign * halfTireW * 0.65;
        const clx = lx + latOff;
        const wx = px + clx * cosY + lz * sinY;
        const wz = pz - clx * sinY + lz * cosY;
        driveSurfaceHeightAtToRef(wx, wz, _tmpSurfSample);
        if (_tmpSurfSample.y > bestY) bestY = _tmpSurfSample.y;
        if (_tmpSurfSample.curbFactor > maxCurb) maxCurb = _tmpSurfSample.curbFactor;
      }
      const edgeLx = lx + sign * halfTireW * 0.35;
      for (let i = 0; i < 2; i++) {
        const clz = lz + (i === 0 ? 0.15 : -0.15);
        const wx = px + edgeLx * cosY + clz * sinY;
        const wz = pz - edgeLx * sinY + clz * cosY;
        driveSurfaceHeightAtToRef(wx, wz, _tmpSurfSample);
        const arcDropY = _tmpSurfSample.y - 0.032;
        if (arcDropY > bestY) bestY = arcDropY;
        if (_tmpSurfSample.curbFactor > maxCurb) maxCurb = _tmpSurfSample.curbFactor;
      }
      out.y = bestY;
      out.curbFactor = maxCurb;
      return out;
    };

    const sFL = sampleTirePatchInto(frontHalfTrack, this.spec.frontTireZ, this.spec.frontHalfTireW, _sFL);
    const sFR = sampleTirePatchInto(-frontHalfTrack, this.spec.frontTireZ, this.spec.frontHalfTireW, _sFR);
    const sRL = sampleTirePatchInto(rearHalfTrack, this.spec.rearTireZ, this.spec.rearHalfTireW, _sRL);
    const sRR = sampleTirePatchInto(-rearHalfTrack, this.spec.rearTireZ, this.spec.rearHalfTireW, _sRR);

    const gFL = sFL.y;
    const gFR = sFR.y;
    const gRL = sRL.y;
    const gRR = sRR.y;
    const gFront = (gFL + gFR) * 0.5;
    const gRear = (gRL + gRR) * 0.5;
    const gLeft = (gFL + gRL) * 0.5;
    const gRight = (gFR + gRR) * 0.5;

    this.cachedCornerGround.gFL = gFL;
    this.cachedCornerGround.gFR = gFR;
    this.cachedCornerGround.gRL = gRL;
    this.cachedCornerGround.gRR = gRR;
    this.cachedCornerGround.cFL = sFL.curbFactor;
    this.cachedCornerGround.cFR = sFR.curbFactor;
    this.cachedCornerGround.cRL = sRL.curbFactor;
    this.cachedCornerGround.cRR = sRR.curbFactor;
    this.cachedCornerGround.avgGroundY = (gFL + gFR + gRL + gRR) * 0.25;
    this.cachedCornerGround.slopePitch = -Math.atan2(gFront - gRear, wheelbase);
    this.cachedCornerGround.slopeRoll = Math.atan2(gLeft - gRight, effectiveTrackWidth);
    this.hasSampledCornersThisStep = true;
  }

  /**
   * Called BEFORE scene.render() steps Havok physics.
   * Reads post-collision Havok state from last step, solves ArcadeRaycastVehicle 4-wheel
   * suspension/anti-roll/skid dynamics, and feeds linear & angular velocity into Havok.
   */
  public prePhysicsStep(dt: number, input: CarInputState, flags: CarControlFlags) {
    const safeDt = Math.min(dt, 0.05);
    this.elapsed += safeDt;
    if (this.impactCooldown > 0) this.impactCooldown = Math.max(0, this.impactCooldown - safeDt);
    if (this.sparkCooldown > 0) this.sparkCooldown = Math.max(0, this.sparkCooldown - safeDt);
    if (this.wallGrazeCooldown > 0) this.wallGrazeCooldown = Math.max(0, this.wallGrazeCooldown - safeDt);
    if (this.wallScrapeIntensity > 0) {
      this.wallScrapeIntensity = Math.max(0, this.wallScrapeIntensity - safeDt * 7.5);
    }
    if (this.autoShiftCooldown > 0) this.autoShiftCooldown = Math.max(0, this.autoShiftCooldown - safeDt);

    if (this.needsPreStepSync) {
      this.needsPreStepSync = false;
    } else {
      this.physBody.disablePreStep = true;
    }

    // Read Havok post-collision position, orientation, and linear velocity
    this.pos.x = this.physNode.position.x;
    this.pos.z = this.physNode.position.z;
    if (this.physNode.rotationQuaternion) {
      this.yaw = extractYawFromQuat(this.physNode.rotationQuaternion);
    }

    this.physBody.getLinearVelocityToRef(_tmpVel);
    this.pendingImpactSpeed = 0;
    this.pendingImpactScrape = 0;
    this.pendingCameraImpact = 0;
    this.pendingCameraImpactSide = 0;
    this.pendingSpark.active = false;
    this.externalBodyImpactSpeed = 0;
    if (this.activePhysicsEngine !== 'rapier') {
      this.externalBodyScrape = 0;
      this.externalIsAirborne = false;
      this.externalCanRightCar = false;
      this.externalTireHeatRear = 0;
      this.externalTireHeatFront = 0;
      this.externalCurbRumble = 0;
    }
    const roadDist = distToRoadXZ(this.pos.x, this.pos.z);
    let wallGrazeNormalX = 0;
    let wallGrazeNormalZ = 0;
    let hadExternalVelocityEvent = false;
    if (this.hasPrevCommand) {
      const preVx = this.lastCommandedVx;
      const preVz = this.lastCommandedVz;
      const preVelMag = Math.hypot(preVx, preVz);
      const dvx = _tmpVel.x - preVx;
      const dvz = _tmpVel.z - preVz;
      const deltaV = Math.hypot(dvx, dvz);
      const nearBarrier = roadDist >= 6.8;
      const minReprojDeltaV = this.wallGrazeCooldown > 0 ? 0.45 : 1.15;

      let resolvedWallNx = 0;
      let resolvedWallNz = 0;
      let grazingAngleDeg = 90;

      if (deltaV > minReprojDeltaV && preVelMag > 1.5) {
        const impNx = dvx / deltaV;
        const impNz = dvz / deltaV;
        const vDotImpN = (preVx * impNx + preVz * impNz) / preVelMag;
        const angleToNormalDeg = Math.acos(clamp(Math.abs(vDotImpN), 0, 1)) * RAD2DEG;
        grazingAngleDeg = 90 - angleToNormalDeg;
        resolvedWallNx = impNx;
        resolvedWallNz = impNz;

        // Guard against curved segmented barrier seams falsely reporting a frontal impulse on shallow wall slides
        if (nearBarrier) {
          this.trackWpHint = findNearestWaypointIdx(this.pos.x, this.pos.z, this.trackWpHint);
          const wp = TRACK_WAYPOINTS[this.trackWpHint];
          const trackLat = (this.pos.x - wp.x) * wp.rightX + (this.pos.z - wp.z) * wp.rightZ;
          const inPitYard =
            Math.abs(this.pos.x) < 35 && this.pos.z > -62 && this.pos.z < 68 && Math.abs(trackLat) > 10.5;
          if (!inPitYard && Math.abs(trackLat) >= 7.55) {
            const barNx = -Math.sign(trackLat) * wp.rightX;
            const barNz = -Math.sign(trackLat) * wp.rightZ;
            const impIntoTrack = dvx * barNx + dvz * barNz;
            const vDotBarN = (preVx * barNx + preVz * barNz) / preVelMag;
            if (impIntoTrack >= -0.15 * deltaV && vDotBarN <= 0.35) {
              const barGrazingDeg = 90 - Math.acos(clamp(Math.abs(vDotBarN), 0, 1)) * RAD2DEG;
              if (barGrazingDeg < 34 && barGrazingDeg < grazingAngleDeg) {
                resolvedWallNx = barNx;
                resolvedWallNz = barNz;
                grazingAngleDeg = barGrazingDeg;
              }
            }
          }
        }
      }

      if (deltaV > 1.15) {
        const sinPre = Math.sin(this.yaw);
        const cosPre = Math.cos(this.yaw);
        const dvLocalX = dvx * cosPre - dvz * sinPre;
        const dvLocalZ = dvx * sinPre + dvz * cosPre;
        const longImpulseRatio = Math.abs(dvLocalZ) / deltaV;
        const latImpulseRatio = Math.abs(dvLocalX) / deltaV;
        const preSpeed = preVx * sinPre + preVz * cosPre;
        const lateralContact = (longImpulseRatio < 0.84 && latImpulseRatio > 0.30) || grazingAngleDeg < 34;
        const slideFactor = clamp((Math.abs(preSpeed) - 1.5) / 14.0, 0, 1);

        if (this.sparkCooldown <= 0 && (nearBarrier || lateralContact || deltaV > 2.0)) {
          const halfW = this.spec.physBoxSize[0] * 0.5;
          const halfL = this.spec.physBoxSize[2] * 0.5;
          const wallSideLocal =
            nearBarrier && (resolvedWallNx !== 0 || resolvedWallNz !== 0)
              ? -(resolvedWallNx * cosPre - resolvedWallNz * sinPre)
              : 0;
          const localX =
            Math.abs(dvLocalX) > 0.25
              ? -Math.sign(dvLocalX) * halfW
              : Math.abs(wallSideLocal) > 0.15
                ? Math.sign(wallSideLocal) * halfW
                : (Math.random() - 0.5) * halfW * 1.1;
          const localZ =
            Math.abs(dvLocalX) > 0.25 || Math.abs(wallSideLocal) > 0.15
              ? dvLocalZ < -0.35
                ? halfL * 0.62
                : dvLocalZ > 0.35
                  ? -halfL * 0.58
                  : (Math.random() - 0.5) * halfL * 0.85
              : dvLocalZ < 0
                ? halfL * 0.92
                : -halfL * 0.92;

          this.pendingSpark.active = true;
          this.pendingSpark.worldX = this.pos.x + localX * cosPre + localZ * sinPre;
          this.pendingSpark.worldY = this.pos.y + 0.36 + Math.random() * 0.24;
          this.pendingSpark.worldZ = this.pos.z - localX * sinPre + localZ * cosPre;
          this.pendingSpark.normalX = resolvedWallNx || dvx / deltaV;
          this.pendingSpark.normalZ = resolvedWallNz || dvz / deltaV;
          this.pendingSpark.carVx = preVx;
          this.pendingSpark.carVz = preVz;
          this.pendingSpark.deltaV = deltaV;
          this.pendingSpark.scrapeFactor =
            nearBarrier || lateralContact
              ? clamp(Math.max(latImpulseRatio, grazingAngleDeg < 34 ? 0.65 : 0.35) * (0.4 + 0.6 * slideFactor), 0.2, 1.0)
              : 0.25;
          this.sparkCooldown = 0.028;
        }

        if (deltaV > 1.15 && this.impactCooldown <= 0) {
          this.pendingImpactSpeed = deltaV;
          const strictLateral = (longImpulseRatio < 0.78 && latImpulseRatio > 0.40) || grazingAngleDeg < 34;
          this.pendingImpactScrape =
            (nearBarrier || strictLateral) && slideFactor > 0.05
              ? clamp(Math.max(latImpulseRatio, grazingAngleDeg < 34 ? 0.60 : 0.45) * (0.45 + 0.55 * slideFactor), 0.15, 1.0)
              : 0;
          this.impactCooldown = 0.15;
        }
      }

      if (nearBarrier && deltaV > 0.35 && preVelMag > 1.5) {
        const scrapeTarget = clamp(
          (preVelMag / 24.0) * (0.45 + 0.55 * clamp(deltaV / 5.0, 0.25, 1.0)),
          0.16,
          1.0,
        );
        this.wallScrapeIntensity = Math.max(this.wallScrapeIntensity, scrapeTarget);
      }

      if (deltaV > minReprojDeltaV) {
        const sinPre = Math.sin(this.yaw);
        const cosPre = Math.cos(this.yaw);
        const preSpeed = preVx * sinPre + preVz * cosPre;
        const postLongSpeed = _tmpVel.x * sinPre + _tmpVel.z * cosPre;
        const postLatVel = _tmpVel.x * cosPre - _tmpVel.z * sinPre;

        const maxAllowedPostSpeed = Math.max(
          78.0,
          this.spec.gearMaxSpeeds[this.spec.gearMaxSpeeds.length - 1] * 1.2,
        );

        if (grazingAngleDeg < 34 && Math.abs(preSpeed) > 2.0 && preVelMag > 1.5) {
          // Shallow (<34 deg) lateral barrier graze: project tangential velocity, preserve 88% on entry,
          // apply light sliding friction on sustained contact, apply 0.45 m/s lateral separation away from guardrail
          const scrapeStrength = clamp(
            (preVelMag / 24.0) * (0.5 + 0.5 * clamp(deltaV / 4.5, 0.25, 1.0)),
            0.22,
            1.0,
          );
          this.wallScrapeIntensity = Math.max(this.wallScrapeIntensity, scrapeStrength);

          const vDotWallN = preVx * resolvedWallNx + preVz * resolvedWallNz;
          const vTangX = preVx - vDotWallN * resolvedWallNx;
          const vTangZ = preVz - vDotWallN * resolvedWallNz;
          const tangLongSpeed = vTangX * sinPre + vTangZ * cosPre;
          const tangMag = Math.hypot(vTangX, vTangZ);
          const baseTangSpeed = Math.max(Math.abs(tangLongSpeed), tangMag * 0.90);

          const isInitialGraze = this.wallGrazeCooldown <= 0;
          const sideSign =
            Math.sign(resolvedWallNx * cosPre - resolvedWallNz * sinPre) ||
            Math.sign(dvx * cosPre - dvz * sinPre);

          if (isInitialGraze) {
            const preservedSpeed =
              Math.sign(preSpeed) * Math.max(Math.abs(postLongSpeed), baseTangSpeed * 0.88);
            this.speed = clamp(preservedSpeed, -15, maxAllowedPostSpeed);
            this.wallGrazeCooldown = 0.24;

            const camStrength =
              clamp((deltaV - 0.6) / 14.0, 0.22, 0.68) * clamp(preVelMag / 22.0, 0.35, 1.0);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, camStrength);
            this.pendingCameraImpactSide = sideSign;
            this.impactRollJolt = clamp(
              this.impactRollJolt - sideSign * camStrength * 0.024,
              -0.045,
              0.045,
            );
            this.impactPitchJolt = clamp(
              this.impactPitchJolt + Math.sign(preSpeed || 1) * camStrength * 0.015,
              -0.048,
              0.048,
            );
          } else {
            const slideFriction = Math.exp(-0.95 * safeDt);
            const slideSpeed =
              Math.sign(preSpeed) * Math.max(Math.abs(postLongSpeed), baseTangSpeed * slideFriction);
            this.speed = clamp(slideSpeed, -15, maxAllowedPostSpeed);
            this.wallGrazeCooldown = 0.16;

            const scrapeTremor = 0.10 * clamp(preVelMag / 28.0, 0.25, 0.80);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, scrapeTremor);
            this.pendingCameraImpactSide = sideSign || this.pendingCameraImpactSide;
          }

          wallGrazeNormalX = resolvedWallNx;
          wallGrazeNormalZ = resolvedWallNz;
          hadExternalVelocityEvent = true;
          this.latVel = clamp(postLatVel * 0.16 + sideSign * 0.45, -3.2, 3.2);
          this.yawRate *= 0.22;
          const yawKick = wrapAngle(this.yaw - this.lastCommandedYaw);
          if (Math.abs(yawKick) > 0.065) {
            this.yaw = wrapAngle(this.lastCommandedYaw + Math.sign(yawKick) * 0.065);
            this.physBody.disablePreStep = false;
            this.needsPreStepSync = true;
            if (this.physNode.rotationQuaternion) {
              Quaternion.RotationYawPitchRollToRef(this.yaw, 0, 0, this.physNode.rotationQuaternion);
            }
          }
        } else if (deltaV > 1.15) {
          this.speed = clamp(postLongSpeed, -15, maxAllowedPostSpeed);
          this.latVel = clamp(postLatVel, -24, 24);
          hadExternalVelocityEvent = true;
          if (deltaV > 2.2) {
            const heavyStrength = clamp((deltaV - 1.5) / 16.0, 0.28, 1.0);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, heavyStrength);
            this.pendingCameraImpactSide = Math.sign(dvx * cosPre - dvz * sinPre);
          }
        }
      }
    }

    // Hard map perimeter containment
    const minX = MAP_BOUNDS.minX + 12;
    const maxX = MAP_BOUNDS.maxX - 12;
    const minZ = MAP_BOUNDS.minZ + 12;
    const maxZ = MAP_BOUNDS.maxZ - 12;
    if (this.pos.x < minX || this.pos.x > maxX || this.pos.z < minZ || this.pos.z > maxZ) {
      this.physBody.disablePreStep = false;
      this.needsPreStepSync = true;
      this.pos.x = clamp(this.pos.x, minX, maxX);
      this.pos.z = clamp(this.pos.z, minZ, maxZ);
      this.physNode.position.x = this.pos.x;
      this.physNode.position.z = this.pos.z;
      this.speed *= 0.6;
      this.latVel *= 0.4;
      hadExternalVelocityEvent = true;
    }

    // Keep ONLY the currently active vehicle solver synchronized with Havok impact/wall-graze/containment changes.
    // Inactive engines are never mutated or stepped.
    if (hadExternalVelocityEvent) {
      if (this.activePhysicsEngine === 'jolt' && this.joltVehicle) {
        this.joltVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate, this.yaw);
      } else if (this.activePhysicsEngine === 'rapier' && this.rapierVehicle) {
        this.rapierVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate, this.yaw);
      } else if (this.activePhysicsEngine === 'ammo' && this.ammoVehicle) {
        this.ammoVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate, this.yaw);
      } else if (this.activePhysicsEngine === 'cannon' && this.cannonVehicle) {
        this.cannonVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate, this.yaw);
      } else {
        this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
      }
    } else if (this.activePhysicsEngine === 'arcade') {
      this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
    }

    const absSpeed = Math.abs(this.speed);
    const isSport = flags.driveMode === 'sport';
    const isDrift = flags.driveMode === 'drift';
    const isManual = flags.transmissionMode === 'manual';
    const tune = this.handlingTuning;

    // Surface detection: crisp asphalt vs curbs ("zebras") vs Horizon off-road grass/verge
    this.curbBlend = clamp(1.0 - Math.abs(roadDist - 7.85) / 0.62, 0, 1);
    this.offRoadBlend = clamp((roadDist - 8.45) / 2.1, 0, 1);
    const offRoadRetention = clamp(this.spec.offRoadRetention, 0, 0.9);
    const offRoadPenaltyFactor = 1.0 - offRoadRetention;
    const offRoadPenalty =
      (this.offRoadBlend * 0.18 * offRoadPenaltyFactor +
        this.curbBlend * 0.02 * offRoadPenaltyFactor) /
      Math.max(0.45, tune.offRoadGripScale);
    const minSurfaceGrip = 0.82 + 0.14 * offRoadRetention;
    const surfaceGrip = clamp(1.0 - offRoadPenalty, minSurfaceGrip, 1.0);

    // 1. Progressive Non-Linear Steering + Speed-Sensitive Authority & Caster Auto-Align
    const rawSteer = input.steerInput;
    const absRawSteer = Math.abs(rawSteer);
    const linWeight = clamp(tune.steerLinearity, 0.1, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linWeight * absRawSteer + (1 - linWeight) * absRawSteer * absRawSteer);
    const playerTurnScale = this.isNpcController ? 1.0 : 0.72;
    const maxSteerDeg = clamp(
      (isDrift ? 55.4 : this.spec.maxSteerDeg) * tune.steerAngleScale * playerTurnScale,
      16,
      72,
    );
    const maxSteerRad = maxSteerDeg * DEG2RAD;
    const rawBaseSteerSpeedFactor =
      (isDrift ? 0.80 : isSport ? 0.60 : 0.55) +
      (isDrift ? 0.20 : isSport ? 0.40 : 0.45) *
        Math.exp(-absSpeed / (isDrift ? 40.0 : isSport ? 35.5 : 32.0));
    const baseSteerSpeedFactor = clamp(
      1.0 - (1.0 - rawBaseSteerSpeedFactor) / Math.max(0.4, tune.highSpeedSteerAuthority * playerTurnScale),
      0.16,
      1.0,
    );
    const trailBrakeLevel = clamp(Math.max(input.brake, this.smoothBrake), 0, 1);
    const brakeTurnAuthority =
      trailBrakeLevel > 0.08 && this.speed > 2.0
        ? (0.68 + 0.16 * smoothstep(0.08, 0.65, trailBrakeLevel)) *
          Math.min(1.15, tune.trailBrakeTurnIn)
        : 0;
    const steerSpeedFactor = Math.max(baseSteerSpeedFactor, brakeTurnAuthority);
    const currentSlipAngle = absSpeed > 1.8 ? Math.atan2(-this.latVel, absSpeed) : 0;
    const absSlip = Math.abs(currentSlipAngle);
    const slipAssistBlend = smoothstep(0.025, 0.11, absSlip);
    const steerInputPresence = smoothstep(0.03, 0.18, absRawSteer);
    const opposingSteer =
      absSlip > 0.01 &&
      absRawSteer > 0.01 &&
      Math.sign(rawSteer) !== Math.sign(currentSlipAngle)
        ? 1
        : 0;
    const counterBlend = opposingSteer * steerInputPresence * slipAssistBlend;
    const handsOffBlend =
      (1 - smoothstep(0.02, 0.13, absRawSteer)) * smoothstep(0.04, 0.14, absSlip);

    const assistGain = clamp(tune.counterSteerAssist, 0, 1.5);
    const targetCounterSteer = clamp(
      (-currentSlipAngle * 0.82) / Math.max(0.15, maxSteerRad),
      -1,
      1,
    );
    const counterSpeedFloor = isDrift ? 0.96 : 0.88;
    const effectiveSteerSpeedFactor =
      steerSpeedFactor +
      (Math.max(steerSpeedFactor, counterSpeedFloor) - steerSpeedFactor) *
        counterBlend *
        Math.min(1.0, assistGain);
    const driverTargetSteer = shapedSteer * effectiveSteerSpeedFactor;
    const autoCounterSteer =
      targetCounterSteer * (isDrift ? 0.82 : isSport ? 0.74 : 0.66) * clamp(assistGain, 0, 1.35);
    const targetSteer =
      driverTargetSteer +
      (autoCounterSteer - driverTargetSteer) * handsOffBlend * Math.min(1.0, assistGain);

    const speedNorm = clamp(absSpeed / 52.0, 0, 1);
    const turnInLambda = (17.4 - speedNorm * 4.0) * this.spec.steerRespBoost;
    const centerReturnBlend = 1 - smoothstep(0.02, 0.14, absRawSteer);
    const baseDriverLambda = isDrift
      ? Math.max(12.0, turnInLambda + 1.0)
      : turnInLambda;
    const activeSteerLambda =
      baseDriverLambda + (15.5 - baseDriverLambda) * centerReturnBlend;
    const handsOffLambda = isDrift ? 14.5 : 16.5;
    const steerLambda =
      (activeSteerLambda +
        (handsOffLambda - activeSteerLambda) * handsOffBlend +
        (19.0 - activeSteerLambda) * counterBlend * (1 - handsOffBlend)) *
      tune.steerSpeedScale;
    this.steer = damp(this.steer, targetSteer, steerLambda, safeDt);

    // Visual front wheels show driver steering + smooth caster alignment during drifts
    const casterRatio = clamp(-currentSlipAngle / (32 * DEG2RAD), -0.65, 0.65);
    const visualCasterWeight =
      (1 - smoothstep(0.03, 0.20, absRawSteer)) * (1 - handsOffBlend);
    const targetVisualSteer = clamp(
      this.steer + casterRatio * 0.52 * visualCasterWeight,
      -1,
      1,
    );
    this.visualSteer = damp(this.visualSteer, targetVisualSteer, 14.5 * tune.steerSpeedScale, safeDt);

    // 2. 6-Speed Gearbox (Auto OR Pushbutton Manual) + Progressive ABS Braking
    if (input.throttle > 0.02 && input.brake <= 0.02) {
      this.smoothBrake = 0;
    } else {
      const brakeBuildRate =
        (input.brake > this.smoothBrake ? 14.5 : 19.0) * clamp(tune.brakeForceScale, 0.7, 1.5);
      this.smoothBrake = damp(this.smoothBrake, input.brake, brakeBuildRate, safeDt);
    }
    const absMod = 0.965 + 0.035 * Math.exp(-absSpeed / 28.0);
    const peakBrakeDecel =
      (isSport ? 16.8 : isDrift ? 13.5 : 15.5) * absMod * surfaceGrip * tune.brakeForceScale;

    const draftFactor = clamp(input.slipstreamDraft ?? 0, 0, 1.65);
    const slipstreamSpeedMult = 1.0 + draftFactor * 0.06;
    const driveThrottle = input.throttle;

    const maxReverseSpeed = 13.5 * clamp(tune.topSpeedScale, 0.8, 1.25);
    const torqueMult = (isSport ? 1.15 : isDrift ? 1.12 : 1.0) * tune.engineTorqueScale;
    const topSpeedScale = tune.topSpeedScale;
    const gearMaxSpeeds = this.spec.gearMaxSpeeds;
    const gearTorque = this.spec.gearTorque;
    const numGears = gearMaxSpeeds.length;
    const topGearIdx = numGears - 1;
    const maxCarSpeed =
      (isSport ? gearMaxSpeeds[topGearIdx] * 1.05 : gearMaxSpeeds[topGearIdx]) *
      topSpeedScale *
      slipstreamSpeedMult;
    let engineAccel = 0;
    let brakeDecel = 0;
    const kickdown = driveThrottle > 0.85 ? 1.0 : 0.0;

    const evalV8TorqueCurve = (rawRatio: number): number => {
      const r = clamp(rawRatio, 0.15, 1.0);
      if (this.spec.torqueProfile === 'baja_offroad') {
        if (r < 0.42) {
          const t = (r - 0.15) / 0.27;
          return 0.96 + 0.22 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.74) {
          return 1.18 - 0.06 * ((r - 0.42) / 0.32);
        }
        const t = (r - 0.74) / 0.26;
        return 1.12 - 0.20 * (t * t);
      }
      if (this.spec.torqueProfile === 'rally_turbo') {
        if (r < 0.38) {
          const t = (r - 0.15) / 0.23;
          return 0.82 + 0.22 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.84) {
          const mid = 1.0 - Math.abs((r - 0.68) / 0.16);
          return 1.06 + 0.09 * Math.max(0, mid);
        }
        const t = (r - 0.84) / 0.16;
        return 1.06 - 0.13 * (t * t);
      }
      if (this.spec.torqueProfile === 'flat6_sport') {
        if (r < 0.50) {
          const t = (r - 0.15) / 0.35;
          return 0.76 + 0.34 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.88) {
          const mid = 1.0 - Math.abs((r - 0.72) / 0.18);
          return 1.10 + 0.08 * Math.max(0, mid);
        }
        const t = (r - 0.88) / 0.12;
        return 1.10 - 0.10 * (t * t);
      }
      if (r < 0.55) {
        const t = (r - 0.15) / 0.40;
        return 0.74 + 0.38 * Math.sin(t * Math.PI * 0.5);
      }
      if (r <= 0.82) {
        const mid = 1.0 - Math.abs((r - 0.685) / 0.135);
        return 1.10 + 0.04 * Math.max(0, mid);
      }
      const t = (r - 0.82) / 0.18;
      return 1.10 - 0.18 * (t * t);
    };

    // Handbrake locks the rear axle (handled inside ArcadeRaycastVehicle); the service brake is
    // suppressed, but engine torque stays available so throttle + handbrake can hold a drift.
    if (isManual) {
      if (!input.handbrake && (input.brake > 0.02 || (this.smoothBrake > 0.02 && driveThrottle <= 0.02))) {
        brakeDecel = peakBrakeDecel * this.smoothBrake;
      } else if (this.gear === 0) {
        engineAccel = 0;
      } else if (this.gear === -1) {
        if (input.throttle > 0.01) {
          if (this.speed > 0.45) {
            brakeDecel = 15.5 * tune.brakeForceScale * input.throttle;
          } else {
            const revRatio = clamp(-this.speed / maxReverseSpeed, 0, 1);
            engineAccel = -10.2 * torqueMult * (1.0 - 0.68 * revRatio) * input.throttle;
          }
        }
      } else {
        const gearIdx = clamp(this.gear - 1, 0, topGearIdx);
        const maxGearSpd =
          gearMaxSpeeds[gearIdx] *
          topSpeedScale *
          (isSport ? 1.05 : 1.0) *
          (gearIdx === topGearIdx ? slipstreamSpeedMult : 1.0);
        const baseTorque = gearTorque[gearIdx] * torqueMult;
        if (driveThrottle > 0.01) {
          if (this.speed < -0.45) {
            brakeDecel = 16.0 * tune.brakeForceScale * driveThrottle;
          } else {
            const fwd = Math.max(0, this.speed);
            const speedRatio = fwd / maxGearSpd;
            const rpmRatio = clamp(0.15 + 0.85 * clamp(speedRatio, 0, 1) + this.wheelspinSlip * 0.18, 0.15, 1.0);
            const torqueCurve = evalV8TorqueCurve(rpmRatio);
            const limiterFade = speedRatio > 0.94 ? Math.max(-0.4, 1.0 - (speedRatio - 0.94) / 0.06) : 1.0;
            engineAccel = baseTorque * torqueCurve * limiterFade * driveThrottle;
          }
        } else {
          // Gentle engine compression braking when off-throttle in gear
          engineAccel = this.speed > 0.5 ? -(numGears - gearIdx) * 0.24 : 0;
        }
      }
    } else if (!input.handbrake && (input.brake > 0.02 || (this.smoothBrake > 0.02 && this.speed > 0.45 && driveThrottle <= 0.02))) {
      if (this.gear !== -1 && this.speed > 0.45) {
        brakeDecel = peakBrakeDecel * this.smoothBrake;
        let targetBrakeGear = numGears;
        for (let g = 1; g <= numGears; g++) {
          if (this.speed < gearMaxSpeeds[g - 1] * topSpeedScale * 0.74) {
            targetBrakeGear = g;
            break;
          }
        }
        if (targetBrakeGear < this.gear) this.gear = targetBrakeGear;
      } else {
        this.gear = -1;
        const revRatio = clamp(-this.speed / maxReverseSpeed, 0, 1);
        engineAccel = -9.2 * torqueMult * (1.0 - 0.68 * revRatio) * input.brake;
      }
    } else if (driveThrottle > 0.01) {
      if (this.gear === -1 && this.speed < -0.35) {
        brakeDecel = 16.5 * tune.brakeForceScale * driveThrottle;
      } else {
        if (this.gear < 1) this.gear = 1;
        const fwd = Math.max(0, this.speed);
        const shiftBias = isSport || isDrift ? 1.04 : 1.0;
        if (this.autoShiftCooldown <= 0) {
          const prevGear = this.gear;
          if (this.gear < numGears && fwd > gearMaxSpeeds[this.gear - 1] * topSpeedScale * 0.93 * shiftBias) {
            this.gear += 1;
          } else if (
            this.gear > 1 &&
            fwd < gearMaxSpeeds[this.gear - 2] * topSpeedScale * (0.76 + kickdown * 0.08)
          ) {
            this.gear -= 1;
          }
          if (this.gear !== prevGear) {
            this.autoShiftCooldown = isSport || isDrift ? 0.28 : 0.36;
          }
        }

        const gearIdx = clamp(this.gear - 1, 0, topGearIdx);
        const maxGearSpd =
          gearMaxSpeeds[gearIdx] *
          topSpeedScale *
          (isSport ? 1.05 : 1.0) *
          (gearIdx === topGearIdx ? slipstreamSpeedMult : 1.0);
        const baseTorque = gearTorque[gearIdx] * torqueMult;
        const speedRatio = clamp(fwd / maxGearSpd, 0, 1.04);
        const rpmRatio = clamp(0.15 + 0.85 * clamp(speedRatio, 0, 1) + this.wheelspinSlip * 0.18, 0.15, 1.0);
        const limiterFade =
          gearIdx === topGearIdx && speedRatio > 0.96
            ? Math.max(0, 1.0 - (speedRatio - 0.96) / 0.045)
            : 1.0;
        engineAccel = baseTorque * evalV8TorqueCurve(rpmRatio) * limiterFade * driveThrottle;
      }
    } else if (this.speed >= 0) {
      for (let g = 1; g <= numGears; g++) {
        if (this.speed < gearMaxSpeeds[g - 1] * topSpeedScale * 0.72 || g === numGears) {
          this.gear = g;
          break;
        }
      }
      if (this.speed > 0.5) {
        engineAccel = -0.35;
      }
    }

    if (draftFactor > 0 && engineAccel > 0) {
      engineAccel *= 1.0 + draftFactor * 0.08;
    }
    if (this.offRoadBlend > 0 && engineAccel > 0) {
      engineAccel *= 1.0 - this.offRoadBlend * 0.22 * offRoadPenaltyFactor;
    }

    // Crisp 0.05 s physical gear-engagement ignition cut on every shift + downshift rev-match blip
    if (this.gear !== this.lastGear && this.gear >= 1 && this.lastGear >= 1) {
      this.shiftDipTimer = 0.05;
      if (this.gear < this.lastGear && this.speed > 4.0) {
        this.revMatchTimer = 0.22;
      }
    }
    this.lastGear = this.gear;
    if (this.shiftDipTimer > 0) {
      this.shiftDipTimer = Math.max(0, this.shiftDipTimer - safeDt);
      engineAccel *= 0.08;
    }
    if (this.revMatchTimer > 0) {
      this.revMatchTimer = Math.max(0, this.revMatchTimer - safeDt);
    }

    // 3. Speed-Sensitive Physical Steering Lock & Ackermann Angles for Front Brush Tires
    const wheelbase = this.spec.wheelbase;
    const trackWidth = this.spec.trackWidth;
    const frontHalfTrack = this.spec.frontHalfTrack;
    const rearHalfTrack = this.spec.rearHalfTrack;
    const latSpec = this.spec.peakLatAccel;
    const modePeakLatAccel = isDrift ? latSpec.drift : isSport ? latSpec.sport : latSpec.normal;
    const idealMaxLat = modePeakLatAccel * tune.lateralGripScale * 1.15 * playerTurnScale;
    const highSpeedLockCap =
      absSpeed > 6.0 && this.speed >= -0.5
        ? Math.atan2(wheelbase * idealMaxLat, absSpeed * absSpeed) +
          (isDrift ? 0.26 : isSport ? 0.12 : 0.11) * playerTurnScale +
          absSlip * (0.90 + counterBlend * 0.20) +
          brakeTurnAuthority * 0.12 +
          (input.handbrake ? 0.12 : 0)
        : maxSteerRad;
    const effectiveSteerCap = clamp(
      highSpeedLockCap * clamp(tune.highSpeedSteerAuthority * playerTurnScale, 0.45, 1.4),
      0.09,
      maxSteerRad,
    );
    const physCenterSteerRad = clamp(
      this.steer * maxSteerRad,
      -effectiveSteerCap,
      effectiveSteerCap,
    );

    let physFlAngle = physCenterSteerRad;
    let physFrAngle = physCenterSteerRad;
    if (Math.abs(physCenterSteerRad) > 0.005) {
      const rTurn = wheelbase / Math.tan(Math.abs(physCenterSteerRad));
      const inner = Math.atan(wheelbase / Math.max(0.55, rTurn - trackWidth * 0.5));
      const outer = Math.atan(wheelbase / (rTurn + trackWidth * 0.5));
      if (physCenterSteerRad > 0) {
        physFlAngle = inner;
        physFrAngle = outer;
      } else {
        physFlAngle = -outer;
        physFrAngle = -inner;
      }
    }

    // 4. Sample 4-Corner Ground & Off-Road Patches for ArcadeRaycastVehicle
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    this.sampleCornerGrounds(this.pos.x, this.pos.z, sinY, cosY);
    const cg = this.cachedCornerGround;

    const cornerOffRoad = (lx: number, lz: number, curbF: number): number => {
      if (roadDist <= 5.8) return 0;
      if (curbF > 0.15) return 0;
      const wx = this.pos.x + lx * cosY + lz * sinY;
      const wz = this.pos.z - lx * sinY + lz * cosY;
      return clamp((distToRoadXZ(wx, wz) - 8.45) / 2.1, 0, 1);
    };

    const flOffRoad = cornerOffRoad(frontHalfTrack, this.spec.frontTireZ, cg.cFL);
    const frOffRoad = cornerOffRoad(-frontHalfTrack, this.spec.frontTireZ, cg.cFR);
    const rlOffRoad = cornerOffRoad(rearHalfTrack, this.spec.rearTireZ, cg.cRL);
    const rrOffRoad = cornerOffRoad(-rearHalfTrack, this.spec.rearTireZ, cg.cRR);

    const stabilityControl = this.isNpcController ? 1.35 : clamp(tune.stabilityControl, 0, 1.5);
    const maxDriftAngleRad =
      (this.isNpcController ? 12.0 : isDrift ? 42.0 : isSport ? 24.0 : 18.0) *
        tune.maxDriftAngleScale *
        DEG2RAD +
      (input.handbrake ? 16.0 * clamp(tune.maxDriftAngleScale, 0.7, 1.5) * DEG2RAD : 0);

    let resSpeed: number;
    let resLatVel: number;
    let resYawRate: number;
    let resLongAccel: number;
    let resLatAccel: number;
    let resWheelOmega: [number, number, number, number];
    let resWheelTravelM: [number, number, number, number];
    let resHeaveOffset: number;
    let resWheelspinSlip: number;
    let resSlipRatio: number;
    let resSlipAngleFront: number;
    let resSlipAngleRear: number;
    let resBrakeLock: number;

    if (this.activePhysicsEngine === 'jolt' && this.joltVehicle) {
      const flWx = this.pos.x + frontHalfTrack * cosY + this.spec.frontTireZ * sinY;
      const flWz = this.pos.z - frontHalfTrack * sinY + this.spec.frontTireZ * cosY;
      const frWx = this.pos.x - frontHalfTrack * cosY + this.spec.frontTireZ * sinY;
      const frWz = this.pos.z + frontHalfTrack * sinY + this.spec.frontTireZ * cosY;
      const rlWx = this.pos.x + rearHalfTrack * cosY + this.spec.rearTireZ * sinY;
      const rlWz = this.pos.z - rearHalfTrack * sinY + this.spec.rearTireZ * cosY;
      const rrWx = this.pos.x - rearHalfTrack * cosY + this.spec.rearTireZ * sinY;
      const rrWz = this.pos.z + rearHalfTrack * sinY + this.spec.rearTireZ * cosY;

      const joltRes = this.joltVehicle.step({
        dt: safeDt,
        posX: this.pos.x,
        posZ: this.pos.z,
        yaw: this.yaw,
        avgGroundY: cg.avgGroundY,
        throttle: input.throttle,
        brake: input.brake,
        steerInput: input.steerInput,
        handbrake: input.handbrake,
        revBlip: input.revBlip,
        draftFactor,
        driveMode: flags.driveMode,
        transmissionMode: flags.transmissionMode,
        requestedGear: this.gear,
        tuning: tune,
        nativeParams: this.nativePhysicsParams,
        speedLimitMps: maxCarSpeed,
        maxReverseSpeedMps: maxReverseSpeed,
        wheels: [
          { worldX: flWx, worldZ: flWz, groundY: cg.gFL, offRoadBlend: flOffRoad, curbFactor: cg.cFL },
          { worldX: frWx, worldZ: frWz, groundY: cg.gFR, offRoadBlend: frOffRoad, curbFactor: cg.cFR },
          { worldX: rlWx, worldZ: rlWz, groundY: cg.gRL, offRoadBlend: rlOffRoad, curbFactor: cg.cRL },
          { worldX: rrWx, worldZ: rrWz, groundY: cg.gRR, offRoadBlend: rrOffRoad, curbFactor: cg.cRR },
        ],
      });

      resSpeed = joltRes.speed;
      resLatVel = joltRes.latVel;
      resYawRate = joltRes.yawRate;
      resLongAccel = joltRes.longAccel;
      resLatAccel = joltRes.latAccel;
      resWheelOmega = joltRes.wheelOmega;
      resWheelTravelM = joltRes.wheelTravelM;
      resHeaveOffset = joltRes.heaveOffset;
      resWheelspinSlip = joltRes.wheelspinSlip;
      resSlipRatio = joltRes.slipRatio;
      resSlipAngleFront = joltRes.slipAngleFront;
      resSlipAngleRear = joltRes.slipAngleRear;
      resBrakeLock = joltRes.brakeLock;
      this.externalPitchRad = joltRes.pitchRad;
      this.externalRollRad = joltRes.rollRad;
      this.externalActiveRpm = joltRes.rpm;
      this.externalUsingEngine = true;
      if (flags.transmissionMode === 'auto') {
        this.gear = joltRes.gear;
      }
    } else if (this.activePhysicsEngine === 'rapier' && this.rapierVehicle) {
      const flWx = this.pos.x + frontHalfTrack * cosY + this.spec.frontTireZ * sinY;
      const flWz = this.pos.z - frontHalfTrack * sinY + this.spec.frontTireZ * cosY;
      const frWx = this.pos.x - frontHalfTrack * cosY + this.spec.frontTireZ * sinY;
      const frWz = this.pos.z + frontHalfTrack * sinY + this.spec.frontTireZ * cosY;
      const rlWx = this.pos.x + rearHalfTrack * cosY + this.spec.rearTireZ * sinY;
      const rlWz = this.pos.z - rearHalfTrack * sinY + this.spec.rearTireZ * cosY;
      const rrWx = this.pos.x - rearHalfTrack * cosY + this.spec.rearTireZ * sinY;
      const rrWz = this.pos.z + rearHalfTrack * sinY + this.spec.rearTireZ * cosY;

      const rapRes = this.rapierVehicle.step({
        dt: safeDt,
        posX: this.pos.x,
        posZ: this.pos.z,
        yaw: this.yaw,
        avgGroundY: cg.avgGroundY,
        throttle: input.throttle,
        brake: input.brake,
        steerInput: input.steerInput,
        handbrake: input.handbrake,
        revBlip: input.revBlip,
        draftFactor,
        driveMode: flags.driveMode,
        transmissionMode: flags.transmissionMode,
        requestedGear: this.gear,
        tuning: tune,
        nativeParams: this.nativePhysicsParams,
        speedLimitMps: maxCarSpeed,
        maxReverseSpeedMps: maxReverseSpeed,
        wheels: [
          { worldX: flWx, worldZ: flWz, groundY: cg.gFL, offRoadBlend: flOffRoad, curbFactor: cg.cFL },
          { worldX: frWx, worldZ: frWz, groundY: cg.gFR, offRoadBlend: frOffRoad, curbFactor: cg.cFR },
          { worldX: rlWx, worldZ: rlWz, groundY: cg.gRL, offRoadBlend: rlOffRoad, curbFactor: cg.cRL },
          { worldX: rrWx, worldZ: rrWz, groundY: cg.gRR, offRoadBlend: rrOffRoad, curbFactor: cg.cRR },
        ],
      });

      resSpeed = rapRes.speed;
      resLatVel = rapRes.latVel;
      resYawRate = rapRes.yawRate;
      resLongAccel = rapRes.longAccel;
      resLatAccel = rapRes.latAccel;
      resWheelOmega = rapRes.wheelOmega;
      resWheelTravelM = rapRes.wheelTravelM;
      resHeaveOffset = rapRes.heaveOffset;
      resWheelspinSlip = rapRes.wheelspinSlip;
      resSlipRatio = rapRes.slipRatio;
      resSlipAngleFront = rapRes.slipAngleFront;
      resSlipAngleRear = rapRes.slipAngleRear;
      resBrakeLock = rapRes.brakeLock;
      this.externalPitchRad = rapRes.pitchRad;
      this.externalRollRad = rapRes.rollRad;
      this.externalFullQuat[0] = rapRes.bodyQuat[0];
      this.externalFullQuat[1] = rapRes.bodyQuat[1];
      this.externalFullQuat[2] = rapRes.bodyQuat[2];
      this.externalFullQuat[3] = rapRes.bodyQuat[3];
      this.externalBodyOffsetY = rapRes.bodyOffsetY;
      this.externalBodyHeightAboveGround = rapRes.bodyHeightAboveGround;
      this.externalBodyCenterLocalY = rapRes.bodyCenterLocalY;
      this.externalIsFlipped = rapRes.isFlipped;
      this.externalIsAirborne = rapRes.isAirborne;
      this.externalCanRightCar = rapRes.isBodyTiltWarning || rapRes.isFlipped;
      this.externalBodyScrape = rapRes.bodyScrapeIntensity;
      this.externalBodyImpactSpeed = rapRes.groundImpactSpeed;
      this.externalScrapeContact.x = rapRes.scrapeContactX;
      this.externalScrapeContact.y = rapRes.scrapeContactY;
      this.externalScrapeContact.z = rapRes.scrapeContactZ;
      this.externalScrapeContact.vx = rapRes.scrapeVx;
      this.externalScrapeContact.vz = rapRes.scrapeVz;
      this.externalIsBurnoutOrDonut = rapRes.isBurnoutOrDonut;
      this.externalTireHeatRear = rapRes.tireTempRear;
      this.externalTireHeatFront = rapRes.tireTempFront;
      this.externalCurbRumble = rapRes.curbRumbleIntensity;
      this.externalUseFullQuat =
        rapRes.isFlipped ||
        rapRes.isAirborne ||
        Math.abs(rapRes.rollRad) > 0.14 ||
        Math.abs(rapRes.pitchRad) > 0.14 ||
        rapRes.bodyOffsetY > 0.18;
      if (rapRes.groundImpactSpeed > 1.35) {
        const camShakeHit = clamp(rapRes.groundImpactSpeed / 13.5, 0.12, 0.85);
        if (camShakeHit > this.pendingCameraImpact) {
          this.pendingCameraImpact = camShakeHit;
          this.pendingCameraImpactSide = Math.sign(rapRes.rollRad) || (Math.random() < 0.5 ? -1 : 1);
        }
        if (this.impactCooldown <= 0 && rapRes.groundImpactSpeed > 1.8) {
          this.pendingImpactSpeed = Math.max(this.pendingImpactSpeed, rapRes.groundImpactSpeed);
          if (rapRes.bodyScrapeIntensity > 0.08) {
            this.pendingImpactScrape = Math.max(this.pendingImpactScrape, rapRes.bodyScrapeIntensity * 0.85);
          }
          this.impactCooldown = 0.16;
        }
      }
      this.externalActiveRpm = rapRes.rpm;
      this.externalUsingEngine = true;
      if (flags.transmissionMode === 'auto') {
        this.gear = rapRes.gear;
      }
    } else if (this.activePhysicsEngine === 'ammo' && this.ammoVehicle) {
      const flWx = this.pos.x + frontHalfTrack * cosY + this.spec.frontTireZ * sinY;
      const flWz = this.pos.z - frontHalfTrack * sinY + this.spec.frontTireZ * cosY;
      const frWx = this.pos.x - frontHalfTrack * cosY + this.spec.frontTireZ * sinY;
      const frWz = this.pos.z + frontHalfTrack * sinY + this.spec.frontTireZ * cosY;
      const rlWx = this.pos.x + rearHalfTrack * cosY + this.spec.rearTireZ * sinY;
      const rlWz = this.pos.z - rearHalfTrack * sinY + this.spec.rearTireZ * cosY;
      const rrWx = this.pos.x - rearHalfTrack * cosY + this.spec.rearTireZ * sinY;
      const rrWz = this.pos.z + rearHalfTrack * sinY + this.spec.rearTireZ * cosY;

      const ammoRes = this.ammoVehicle.step({
        dt: safeDt,
        posX: this.pos.x,
        posZ: this.pos.z,
        yaw: this.yaw,
        avgGroundY: cg.avgGroundY,
        throttle: input.throttle,
        brake: input.brake,
        steerInput: input.steerInput,
        handbrake: input.handbrake,
        revBlip: input.revBlip,
        draftFactor,
        driveMode: flags.driveMode,
        transmissionMode: flags.transmissionMode,
        requestedGear: this.gear,
        tuning: tune,
        nativeParams: this.nativePhysicsParams,
        speedLimitMps: maxCarSpeed,
        maxReverseSpeedMps: maxReverseSpeed,
        wheels: [
          { worldX: flWx, worldZ: flWz, groundY: cg.gFL, offRoadBlend: flOffRoad, curbFactor: cg.cFL },
          { worldX: frWx, worldZ: frWz, groundY: cg.gFR, offRoadBlend: frOffRoad, curbFactor: cg.cFR },
          { worldX: rlWx, worldZ: rlWz, groundY: cg.gRL, offRoadBlend: rlOffRoad, curbFactor: cg.cRL },
          { worldX: rrWx, worldZ: rrWz, groundY: cg.gRR, offRoadBlend: rrOffRoad, curbFactor: cg.cRR },
        ],
      });

      resSpeed = ammoRes.speed;
      resLatVel = ammoRes.latVel;
      resYawRate = ammoRes.yawRate;
      resLongAccel = ammoRes.longAccel;
      resLatAccel = ammoRes.latAccel;
      resWheelOmega = ammoRes.wheelOmega;
      resWheelTravelM = ammoRes.wheelTravelM;
      resHeaveOffset = ammoRes.heaveOffset;
      resWheelspinSlip = ammoRes.wheelspinSlip;
      resSlipRatio = ammoRes.slipRatio;
      resSlipAngleFront = ammoRes.slipAngleFront;
      resSlipAngleRear = ammoRes.slipAngleRear;
      resBrakeLock = ammoRes.brakeLock;
      this.externalPitchRad = ammoRes.pitchRad;
      this.externalRollRad = ammoRes.rollRad;
      this.externalActiveRpm = ammoRes.rpm;
      this.externalUsingEngine = true;
      if (flags.transmissionMode === 'auto') {
        this.gear = ammoRes.gear;
      }
    } else if (this.activePhysicsEngine === 'cannon' && this.cannonVehicle) {
      const flWx = this.pos.x + frontHalfTrack * cosY + this.spec.frontTireZ * sinY;
      const flWz = this.pos.z - frontHalfTrack * sinY + this.spec.frontTireZ * cosY;
      const frWx = this.pos.x - frontHalfTrack * cosY + this.spec.frontTireZ * sinY;
      const frWz = this.pos.z + frontHalfTrack * sinY + this.spec.frontTireZ * cosY;
      const rlWx = this.pos.x + rearHalfTrack * cosY + this.spec.rearTireZ * sinY;
      const rlWz = this.pos.z - rearHalfTrack * sinY + this.spec.rearTireZ * cosY;
      const rrWx = this.pos.x - rearHalfTrack * cosY + this.spec.rearTireZ * sinY;
      const rrWz = this.pos.z + rearHalfTrack * sinY + this.spec.rearTireZ * cosY;

      const cannonRes = this.cannonVehicle.step({
        dt: safeDt,
        posX: this.pos.x,
        posZ: this.pos.z,
        yaw: this.yaw,
        avgGroundY: cg.avgGroundY,
        throttle: input.throttle,
        brake: input.brake,
        steerInput: input.steerInput,
        handbrake: input.handbrake,
        revBlip: input.revBlip,
        draftFactor,
        driveMode: flags.driveMode,
        transmissionMode: flags.transmissionMode,
        requestedGear: this.gear,
        tuning: tune,
        nativeParams: this.nativePhysicsParams,
        speedLimitMps: maxCarSpeed,
        maxReverseSpeedMps: maxReverseSpeed,
        wheels: [
          { worldX: flWx, worldZ: flWz, groundY: cg.gFL, offRoadBlend: flOffRoad, curbFactor: cg.cFL },
          { worldX: frWx, worldZ: frWz, groundY: cg.gFR, offRoadBlend: frOffRoad, curbFactor: cg.cFR },
          { worldX: rlWx, worldZ: rlWz, groundY: cg.gRL, offRoadBlend: rlOffRoad, curbFactor: cg.cRL },
          { worldX: rrWx, worldZ: rrWz, groundY: cg.gRR, offRoadBlend: rrOffRoad, curbFactor: cg.cRR },
        ],
      });

      resSpeed = cannonRes.speed;
      resLatVel = cannonRes.latVel;
      resYawRate = cannonRes.yawRate;
      resLongAccel = cannonRes.longAccel;
      resLatAccel = cannonRes.latAccel;
      resWheelOmega = cannonRes.wheelOmega;
      resWheelTravelM = cannonRes.wheelTravelM;
      resHeaveOffset = cannonRes.heaveOffset;
      resWheelspinSlip = cannonRes.wheelspinSlip;
      resSlipRatio = cannonRes.slipRatio;
      resSlipAngleFront = cannonRes.slipAngleFront;
      resSlipAngleRear = cannonRes.slipAngleRear;
      resBrakeLock = cannonRes.brakeLock;
      this.externalPitchRad = cannonRes.pitchRad;
      this.externalRollRad = cannonRes.rollRad;
      this.externalActiveRpm = cannonRes.rpm;
      this.externalUsingEngine = true;
      if (flags.transmissionMode === 'auto') {
        this.gear = cannonRes.gear;
      }
    } else {
      const arcadeRes = this.arcadeVehicle.step({
        dt: safeDt,
        mass: this.spec.mass,
        yawInertia: this.spec.yawInertia,
        wheelbase,
        frontHalfTrack,
        rearHalfTrack,
        engineAccelMps2: engineAccel,
        brakeDecelMps2: brakeDecel,
        handbrake: input.handbrake,
        isDriftMode: isDrift,
        isSportMode: isSport,
        isNpc: this.isNpcController,
        peakLatAccelMps2: modePeakLatAccel * tune.lateralGripScale * playerTurnScale,
        offRoadRetention,
        offRoadGripScale: tune.offRoadGripScale,
        suspensionStiffnessScale: tune.suspensionStiffnessScale,
        weightTransferScale: tune.weightTransferScale,
        driftSlideScale: this.isNpcController ? 0.35 : tune.driftSlideScale,
        launchWheelspinScale: tune.launchWheelspinScale,
        handbrakePowerScale: tune.handbrakePowerScale,
        stabilityControl,
        maxDriftAngleRad,
        speedLimitMps: maxCarSpeed,
        maxReverseSpeedMps: maxReverseSpeed,
        draftFactor,
        nativeParams: this.nativePhysicsParams,
        wheels: [
          { steerAngleRad: physFlAngle, groundY: cg.gFL, offRoadBlend: flOffRoad },
          { steerAngleRad: physFrAngle, groundY: cg.gFR, offRoadBlend: frOffRoad },
          { steerAngleRad: 0, groundY: cg.gRL, offRoadBlend: rlOffRoad },
          { steerAngleRad: 0, groundY: cg.gRR, offRoadBlend: rrOffRoad },
        ],
      });
      resSpeed = arcadeRes.speed;
      resLatVel = arcadeRes.latVel;
      resYawRate = arcadeRes.yawRate;
      resLongAccel = arcadeRes.longAccel;
      resLatAccel = arcadeRes.latAccel;
      resWheelOmega = arcadeRes.wheelOmega;
      resWheelTravelM = arcadeRes.wheelTravelM;
      resHeaveOffset = arcadeRes.heaveOffset;
      resWheelspinSlip = arcadeRes.wheelspinSlip;
      resSlipRatio = arcadeRes.slipRatio;
      resSlipAngleFront = arcadeRes.slipAngleFront;
      resSlipAngleRear = arcadeRes.slipAngleRear;
      resBrakeLock = arcadeRes.brakeLock;
      this.externalActiveRpm = null;
      this.externalUsingEngine = false;
    }

    this.speed = clamp(resSpeed, -maxReverseSpeed, maxCarSpeed);
    this.latVel = resLatVel;
    this.yawRate = resYawRate;
    const nextAbsSpeed = Math.abs(this.speed);
    this.slipAngleRad = nextAbsSpeed > 1.8 ? Math.atan2(-this.latVel, nextAbsSpeed) : 0;
    this.smoothLongAccel = damp(this.smoothLongAccel, resLongAccel, 10.0, safeDt);
    this.smoothLatAccel = damp(this.smoothLatAccel, resLatAccel, 10.0, safeDt);

    this.wheelOmega = resWheelOmega;
    this.wheelTravelM = resWheelTravelM;
    this.heaveOffset = resHeaveOffset;

    const handbrakeSlip = input.handbrake && nextAbsSpeed > 3.5 ? 0.88 : 0;
    const throttleSpinGate = input.throttle > 0.20 ? 1 : 0;
    const movingWheelspin =
      resWheelspinSlip * Math.max(throttleSpinGate, clamp((nextAbsSpeed - 2.2) / 3.0, 0, 1));
    this.wheelspinSlip = damp(
      this.wheelspinSlip,
      movingWheelspin,
      12.0,
      safeDt,
    );
    this.slipRatio = damp(
      this.slipRatio,
      Math.max(
        nextAbsSpeed > 1.8 ? resSlipRatio : 0,
        movingWheelspin,
        handbrakeSlip,
      ),
      12.0,
      safeDt,
    );

    // Per-axle tire slip: lateral slip angle (understeer front / oversteer rear),
    // longitudinal brake lock / ABS (front & rear) and driven wheel spin (including standing burnout & donuts).
    const frontSlipAngle = Math.abs(resSlipAngleFront);
    const rearSlipAngle = Math.abs(resSlipAngleRear);
    const frontCornerSlip = nextAbsSpeed > 6.0 ? smoothstep(0.08, 0.24, frontSlipAngle) : 0;
    const rearCornerSlip = nextAbsSpeed > 2.8 ? smoothstep(0.065, 0.22, rearSlipAngle) : 0;
    const brakeLockRaw =
      input.brake > 0.55 && nextAbsSpeed > 4.5
        ? clamp((input.brake - 0.50) / 0.35, 0, 1) *
          Math.max(resBrakeLock, 0.35 + 0.65 * smoothstep(0.60, 0.95, input.brake))
        : 0;
    const handbrakeLock = input.handbrake && nextAbsSpeed > 3.5 ? 0.92 : 0;
    const activeDrivetrain = this.drivetrain;
    const driveFront = activeDrivetrain !== 'rwd';
    const driveRear = activeDrivetrain !== 'fwd';
    const frontTargetSlip = clamp(
      Math.max(
        frontCornerSlip,
        nextAbsSpeed > 4.5 ? brakeLockRaw * 0.85 : 0,
        driveFront && (nextAbsSpeed > 7.5 || input.throttle > 0.20)
          ? movingWheelspin * (activeDrivetrain === 'fwd' ? 0.95 : 0.55)
          : 0,
      ),
      0,
      1,
    );
    const rearTargetSlip = clamp(
      Math.max(
        rearCornerSlip,
        nextAbsSpeed > 2.2 ? brakeLockRaw * 0.80 : 0,
        handbrakeLock,
        driveRear ? movingWheelspin : 0,
      ),
      0,
      1,
    );
    this.wheelSlipFront = damp(this.wheelSlipFront, frontTargetSlip, 18.0, safeDt);
    this.wheelSlipRear = damp(this.wheelSlipRear, rearTargetSlip, 18.0, safeDt);
    this.brakeLock = damp(
      this.brakeLock,
      clamp(Math.max(brakeLockRaw, resBrakeLock * (input.brake > 0.5 ? 1 : 0)), 0, 1),
      20.0,
      safeDt,
    );

    // 5. Command Havok rigid-body velocities (forward + lateral slip + barrier separation) & terrain-tracking suspension
    const isHavokEngine = this.activePhysicsEngine === 'arcade';
    const hSpringScale = isHavokEngine ? clamp(this.nativePhysicsParams.havokSpringVyScale, 0.5, 2.0) : 1.0;
    const hAngDampScale = isHavokEngine ? clamp(this.nativePhysicsParams.havokAngularDampingScale, 0.2, 2.5) : 1.0;
    const hRestitScale = isHavokEngine ? clamp(this.nativePhysicsParams.havokImpactRestitutionScale, 0.0, 2.5) : 1.0;
    const hFricScale = isHavokEngine ? clamp(this.nativePhysicsParams.havokBodyFrictionScale, 0.0, 3.0) : 1.0;
    this.physBody.setAngularDamping(2.0 * hAngDampScale);
    if (this.physBody.shape) {
      this.physBody.shape.material = {
        restitution: 0.12 * hRestitScale,
        friction: 0.03 * hFricScale,
      };
    }

    let vx = sinY * this.speed + cosY * this.latVel;
    let vz = cosY * this.speed - sinY * this.latVel;
    if (wallGrazeNormalX !== 0 || wallGrazeNormalZ !== 0) {
      const vDotWall = vx * wallGrazeNormalX + vz * wallGrazeNormalZ;
      if (vDotWall < 0.45) {
        const pushDelta = 0.45 - vDotWall;
        vx += wallGrazeNormalX * pushDelta;
        vz += wallGrazeNormalZ * pushDelta;
      }
    }
    const groundDeltaVel = (cg.avgGroundY - this.prevGroundY) / Math.max(safeDt, 0.008);
    this.prevGroundY = cg.avgGroundY;
    const suspStiffSqrt = Math.sqrt(clamp(tune.suspensionStiffnessScale, 0.45, 2.0));
    const springVy = clamp((cg.avgGroundY - this.physNode.position.y) * 22.3 * suspStiffSqrt * hSpringScale, -10, 10);
    const dampedTargetVy = springVy + clamp(groundDeltaVel * 0.20, -2.5, 2.5);
    this.smoothVy = damp(this.smoothVy, dampedTargetVy, 27.7 * suspStiffSqrt * Math.sqrt(hSpringScale), safeDt);
    const vy = clamp(this.smoothVy, -10, 10);

    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    this.lastCommandedYaw = this.yaw;
    this.hasPrevCommand = true;

    _tmpLinVel.set(vx, vy, vz);
    _tmpAngVel.set(0, this.yawRate, 0);
    this.physBody.setLinearVelocity(_tmpLinVel);
    this.physBody.setAngularVelocity(_tmpAngVel);
  }

  /**
   * Called AFTER Havok steps (inside scene.onAfterPhysicsObservable)
   * so car meshes, wheels, suspension, and camera render the exact resolved pose.
   */
  public postPhysicsSync(
    dt: number,
    input: CarInputState,
    flags: CarControlFlags,
    isSoftwareGl: boolean,
    skipTelemetry = false,
    reuseBuffer = false,
  ): CarTelemetry {
    const safeDt = Math.min(dt, 0.05);

    // Read Havok-resolved XZ position and yaw right after physics step
    this.pos.x = this.physNode.position.x;
    this.pos.z = this.physNode.position.z;
    if (this.physNode.rotationQuaternion) {
      this.yaw = extractYawFromQuat(this.physNode.rotationQuaternion);
    }

    const isSport = flags.driveMode === 'sport';
    const isDrift = flags.driveMode === 'drift';
    const isManual = flags.transmissionMode === 'manual';
    const tune = this.handlingTuning;
    const maxSteerDeg = clamp(
      (isDrift ? 55.4 : this.spec.maxSteerDeg) *
        tune.steerAngleScale *
        (this.isNpcController ? 1.0 : 0.72),
      16,
      72,
    );
    const maxSteerRad = maxSteerDeg * DEG2RAD;
    const wheelbase = this.spec.wheelbase;
    const trackWidth = this.spec.trackWidth;
    const frontHalfTrack = this.spec.frontHalfTrack;
    const rearHalfTrack = this.spec.rearHalfTrack;
    const effectiveTrackWidth = frontHalfTrack + rearHalfTrack;
    const frontRadius = this.spec.frontRadius;
    const rearRadius = this.spec.rearRadius;
    const centerSteerRad = this.visualSteer * maxSteerRad;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // 4. Ackermann Front Steering Geometry
    let flAngle = centerSteerRad;
    let frAngle = centerSteerRad;
    if (Math.abs(centerSteerRad) > 0.01) {
      const r = wheelbase / Math.tan(Math.abs(centerSteerRad));
      const inner = Math.atan(wheelbase / Math.max(0.55, r - trackWidth * 0.5));
      const outer = Math.atan(wheelbase / (r + trackWidth * 0.5));
      if (centerSteerRad > 0) {
        flAngle = inner;
        frAngle = outer;
      } else {
        flAngle = -outer;
        frAngle = -inner;
      }
    }

    if (this.rig.steerFL) this.rig.steerFL.rotation.y = flAngle;
    if (this.rig.steerFR) this.rig.steerFR.rotation.y = frAngle;

    // 5. Wheel Spin (from ArcadeRaycastVehicle per-wheel angular velocities) & Gearbox Engine RPM
    const absSpeed = Math.abs(this.speed);
    const effectiveThrottle = input.throttle;
    const solvedFrontOmega = (this.wheelOmega[0] + this.wheelOmega[1]) * 0.5;
    const solvedRearOmega = (this.wheelOmega[2] + this.wheelOmega[3]) * 0.5;
    const isBurnout =
      this.externalIsBurnoutOrDonut ||
      ((input.handbrake || (this.gear >= 1 && input.brake > 0.14)) &&
        effectiveThrottle > 0.25 &&
        absSpeed < 3.4);

    // Faithful visual wheel rotation: road speed / radius, with visible lock under handbrake / hard
    // braking (ABS-stuttered at speed) and wheelspin on launch/burnout.
    const visFrontRadius = Math.max(0.15, this.spec.frontRadius);
    const visRearRadius = Math.max(0.15, this.spec.rearRadius);
    let frontOmegaVis = this.speed / visFrontRadius;
    let rearOmegaVis = this.speed / visRearRadius;
    const driveType = this.drivetrain;
    const spinDir = this.speed >= -0.2 ? 1 : -1;
    const brakeVis = input.brake > 0.5 && absSpeed > 1.0 && !isBurnout;
    if (brakeVis) {
      const lockBase = clamp((input.brake - 0.45) / 0.35, 0, 1);
      // ABS pulsation (~10 Hz) keeps wheels stuttering at speed instead of fully flat-spotting
      const absPulse = absSpeed > 4.0 ? 0.42 + 0.58 * Math.abs(Math.sin(this.elapsed * 62.0)) : 1.0;
      const lockAmt = clamp(lockBase * (absSpeed > 4.0 ? 0.86 : 0.97) * absPulse, 0, 1);
      frontOmegaVis *= 1 - lockAmt;
      rearOmegaVis *= 1 - lockAmt * 0.96;
    }
    const handbrakeLockVis = input.handbrake && !isBurnout && absSpeed > 0.5;
    if (handbrakeLockVis) {
      rearOmegaVis = 0;
    }
    const wheelSpinAmt = clamp(Math.max(this.wheelspinSlip, this.slipRatio * 0.6), 0, 1);
    if (effectiveThrottle > 0.1 && this.gear >= 1 && wheelSpinAmt > 0.02) {
      const spinGain = (absSpeed < 14 ? 1.35 : 0.55) * effectiveThrottle * wheelSpinAmt;
      const spinRadps = 36.0 * spinGain;
      if (driveType !== 'fwd') {
        rearOmegaVis = spinDir * (Math.max(0, rearOmegaVis * spinDir) + spinRadps);
      }
      if (driveType !== 'rwd') {
        frontOmegaVis = spinDir * (Math.max(0, frontOmegaVis * spinDir) + spinRadps * (driveType === 'awd' ? 0.55 : 1.0));
      }
    }
    if (isBurnout) {
      if (driveType !== 'fwd') {
        rearOmegaVis = spinDir * Math.max(24.0, 38.0 * Math.max(0.5, wheelSpinAmt));
      } else {
        frontOmegaVis = spinDir * Math.max(24.0, 38.0 * Math.max(0.5, wheelSpinAmt));
      }
    }
    if (!Number.isFinite(frontOmegaVis)) frontOmegaVis = 0;
    if (!Number.isFinite(rearOmegaVis)) rearOmegaVis = 0;
    this.wheelVisualOmega[0] = frontOmegaVis;
    this.wheelVisualOmega[1] = frontOmegaVis;
    this.wheelVisualOmega[2] = rearOmegaVis;
    this.wheelVisualOmega[3] = rearOmegaVis;

    this.wheelAngleFront += frontOmegaVis * safeDt;
    this.wheelAngleRear += rearOmegaVis * safeDt;

    if (this.rig.wheelFL) this.rig.wheelFL.rotation.x = this.wheelAngleFront;
    if (this.rig.wheelFR) this.rig.wheelFR.rotation.x = this.wheelAngleFront;
    if (this.rig.wheelRL) this.rig.wheelRL.rotation.x = this.wheelAngleRear;
    if (this.rig.wheelRR) this.rig.wheelRR.rotation.x = this.wheelAngleRear;
    void solvedFrontOmega;
    void solvedRearOmega;

    let targetRpm = 840;
    if (this.externalActiveRpm !== null && this.externalUsingEngine) {
      targetRpm = this.externalActiveRpm;
    } else if (
      input.revBlip ||
      this.gear === 0 ||
      isBurnout ||
      (absSpeed < 0.35 && effectiveThrottle > 0.05 && input.brake < 0.05)
    ) {
      const revInput = input.revBlip ? 1.0 : effectiveThrottle;
      targetRpm = 840 + revInput * 5450;
    } else {
      const gearIdx = clamp(this.gear - 1, 0, this.spec.gearRatios.length - 1);
      const ratio = this.gear === -1 ? 2.68 : this.spec.gearRatios[gearIdx];
      const drivenOmega =
        this.drivetrain === 'fwd'
          ? Math.abs(solvedFrontOmega)
          : this.drivetrain === 'awd'
            ? (Math.abs(solvedFrontOmega) + Math.abs(solvedRearOmega)) * 0.5
            : Math.abs(solvedRearOmega);
      const shaftRpm = (drivenOmega * 60) / (2 * Math.PI);
      const roadWheelRpm =
        (absSpeed / (2 * Math.PI * (this.drivetrain === 'fwd' ? frontRadius : rearRadius))) * 60;
      const wheelRpm = Math.max(shaftRpm, roadWheelRpm * (input.handbrake ? 0.35 : 0.85));
      const spinSource = Math.max(this.slipRatio, this.wheelspinSlip);
      const slipRpmFlare = effectiveThrottle * spinSource * 720;
      const revMatchFlare = (this.revMatchTimer / 0.22) * 950;
      targetRpm = Math.max(
        840,
        wheelRpm * ratio * this.spec.finalDrive * 1.07 +
          effectiveThrottle * 460 +
          slipRpmFlare +
          revMatchFlare,
      );
    }
    targetRpm = clamp(targetRpm, 800, 7200);
    this.rpm = damp(
      this.rpm,
      targetRpm,
      this.externalUsingEngine
        ? 18.0
        : effectiveThrottle > 0.1 || input.revBlip || this.revMatchTimer > 0.01
          ? 10.5
          : 4.4,
      safeDt,
    );

    // 7. 4-Corner Tire Footprint Sampling (including 3D Curbs) & ArcadeRaycastVehicle Suspension Articulation
    this.sampleCornerGrounds(this.pos.x, this.pos.z, sinY, cosY);
    const cg = this.cachedCornerGround;
    const gFL = cg.gFL;
    const gFR = cg.gFR;
    const gRL = cg.gRL;
    const gRR = cg.gRR;

    const rawCurbBlend = Math.max(cg.cFL, cg.cFR, cg.cRL, cg.cRR);
    this.curbBlend = damp(this.curbBlend, rawCurbBlend, 20.0, safeDt);

    if (absSpeed > 2.5) {
      const speedKick = clamp(absSpeed / 26.0, 0.25, 1.0);
      const dCFL = Math.max(0, cg.cFL - this.prevWheelCurb[0]);
      const dCFR = Math.max(0, cg.cFR - this.prevWheelCurb[1]);
      const dCRL = Math.max(0, cg.cRL - this.prevWheelCurb[2]);
      const dCRR = Math.max(0, cg.cRR - this.prevWheelCurb[3]);
      if (dCFL > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt + dCFL * 0.012 * speedKick, -0.045, 0.045);
        this.impactPitchJolt = clamp(this.impactPitchJolt - dCFL * 0.008 * speedKick, -0.048, 0.048);
      }
      if (dCFR > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt - dCFR * 0.012 * speedKick, -0.045, 0.045);
        this.impactPitchJolt = clamp(this.impactPitchJolt - dCFR * 0.008 * speedKick, -0.048, 0.048);
      }
      if (dCRL > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt + dCRL * 0.0096 * speedKick, -0.041, 0.041);
        this.impactPitchJolt = clamp(this.impactPitchJolt + dCRL * 0.0064 * speedKick, -0.046, 0.051);
      }
      if (dCRR > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt - dCRR * 0.0096 * speedKick, -0.041, 0.041);
        this.impactPitchJolt = clamp(this.impactPitchJolt + dCRR * 0.0064 * speedKick, -0.046, 0.051);
      }
    }
    this.prevWheelCurb[0] = cg.cFL;
    this.prevWheelCurb[1] = cg.cFR;
    this.prevWheelCurb[2] = cg.cRL;
    this.prevWheelCurb[3] = cg.cRR;

    const suspStiff = clamp(tune.suspensionStiffnessScale, 0.45, 2.0);
    const travelScale = clamp(this.spec.suspTravelScale, 0.8, 1.85);
    const offRoadDampAbsorb = 1.0 - clamp(this.spec.offRoadRetention, 0, 0.9) * 0.55;
    const bodyLeanScale = (1.0 / suspStiff) * travelScale;
    const suspDampScale = Math.sqrt(suspStiff);
    this.heaveY = damp(this.heaveY, cg.avgGroundY, 28.0, safeDt);
    this.pos.y = this.heaveY;

    this.slopePitchRad = damp(this.slopePitchRad, cg.slopePitch, 21.0, safeDt);
    this.slopeRollRad = damp(this.slopeRollRad, cg.slopeRoll, 21.0, safeDt);

    this.impactPitchJolt = damp(this.impactPitchJolt, 0, 11.0, safeDt);
    this.impactRollJolt = damp(this.impactRollJolt, 0, 11.0, safeDt);

    const curbFlutter =
      this.curbBlend > 0.1 && absSpeed > 3.0
        ? Math.sin(this.elapsed * (32 + absSpeed * 1.4)) * 0.008 * this.curbBlend * offRoadDampAbsorb
        : 0;
    const grassFlutter =
      this.offRoadBlend > 0.1 && absSpeed > 3.0
        ? Math.sin(this.elapsed * (22 + absSpeed * 1.1)) * 0.011 * this.offRoadBlend * offRoadDampAbsorb
        : 0;
    const maxPitchSquat = -0.052 * Math.max(1.0, bodyLeanScale);
    const maxPitchDive = 0.060 * Math.max(1.0, bodyLeanScale);
    const maxRollClamp = 0.062 * Math.max(1.0, bodyLeanScale);
    const srcPitch = this.externalUsingEngine ? this.externalPitchRad : this.arcadeVehicle.pitchRad;
    const srcRoll = this.externalUsingEngine ? this.externalRollRad : this.arcadeVehicle.rollRad;
    const targetPitch = clamp(
      srcPitch + this.impactPitchJolt + grassFlutter * 0.9,
      maxPitchSquat,
      maxPitchDive,
    );
    const targetRoll = clamp(
      srcRoll + this.impactRollJolt + curbFlutter * 0.9,
      -maxRollClamp,
      maxRollClamp,
    );
    this.pitchRad = damp(this.pitchRad, targetPitch, 18.0 * suspDampScale, safeDt);
    this.rollRad = damp(this.rollRad, targetRoll, 18.0 * suspDampScale, safeDt);

    // Dynamic negative camber (-0.04 rad) on outside wheels proportional to lateral acceleration
    const latAccel = absSpeed > 0.15 ? this.speed * this.yawRate : 0;
    const camberLatNorm = clamp((this.smoothLatAccel * 0.65 + latAccel * 0.35) / 14.0, -1, 1);
    const camberFL = camberLatNorm < 0 ? -camberLatNorm * 0.04 : 0;
    const camberFR = camberLatNorm > 0 ? -camberLatNorm * 0.04 : 0;
    const camberRL = camberLatNorm < 0 ? -camberLatNorm * 0.04 : 0;
    const camberRR = camberLatNorm > 0 ? -camberLatNorm * 0.04 : 0;

      const cornerPlaneFront = -this.slopePitchRad * (wheelbase * 0.5);
      const cornerPlaneLeftF = this.slopeRollRad * frontHalfTrack;
      const cornerPlaneLeftR = this.slopeRollRad * rearHalfTrack;
      const minWheelDrop = -0.21 * travelScale;
      const maxWheelLift = 0.22 * travelScale;
      const dFL = clamp(gFL - (this.heaveY + cornerPlaneFront + cornerPlaneLeftF), minWheelDrop, maxWheelLift);
      const dFR = clamp(gFR - (this.heaveY + cornerPlaneFront - cornerPlaneLeftF), minWheelDrop, maxWheelLift);
      const dRL = clamp(gRL - (this.heaveY - cornerPlaneFront + cornerPlaneLeftR), minWheelDrop, maxWheelLift);
      const dRR = clamp(gRR - (this.heaveY - cornerPlaneFront - cornerPlaneLeftR), minWheelDrop, maxWheelLift);

      // Off-asphalt micro-roughness only: stays completely smooth on asphalt at any speed,
      // and shakes wheels/chassis when riding curbs or leaving onto the dirt/grass side of the track.
      const offAsphaltMask = Math.max(this.offRoadBlend, this.curbBlend * 0.72);
      const microGate = offAsphaltMask > 0.02 ? smoothstep(1.2, 12.0, absSpeed) * offAsphaltMask : 0;
      const microAmp = microGate * 0.014 * (0.45 + 0.55 * clamp(absSpeed / 28, 0, 1));
      const mFL =
        roadMicroBumpAt(
          this.pos.x + frontHalfTrack * cosY + this.spec.frontTireZ * sinY,
          this.pos.z - frontHalfTrack * sinY + this.spec.frontTireZ * cosY,
        ) * microAmp;
      const mFR =
        roadMicroBumpAt(
          this.pos.x - frontHalfTrack * cosY + this.spec.frontTireZ * sinY,
          this.pos.z + frontHalfTrack * sinY + this.spec.frontTireZ * cosY,
        ) * microAmp;
      const mRL =
        roadMicroBumpAt(
          this.pos.x + rearHalfTrack * cosY + this.spec.rearTireZ * sinY,
          this.pos.z - rearHalfTrack * sinY + this.spec.rearTireZ * cosY,
        ) * microAmp;
      const mRR =
        roadMicroBumpAt(
          this.pos.x - rearHalfTrack * cosY + this.spec.rearTireZ * sinY,
          this.pos.z + rearHalfTrack * sinY + this.spec.rearTireZ * cosY,
        ) * microAmp;
      const microMean = (mFL + mFR + mRL + mRR) * 0.25;
      const microFront = (mFL + mFR) * 0.5;
      const microRear = (mRL + mRR) * 0.5;
      const microLeft = (mFL + mRL) * 0.5;
      const microRight = (mFR + mRR) * 0.5;
      const bodyMicroHeave = microMean * 0.5;
      const bodyMicroPitch = (-(microFront - microRear) / Math.max(0.5, wheelbase)) * 0.65;
      const bodyMicroRoll = ((microLeft - microRight) / Math.max(0.5, trackWidth)) * 0.65;

      // Front wheels visually follow local ground undulation (pitch + cross-slope) on top of steering.
      if (this.rig.steerFL) {
        this.rig.steerFL.rotation.x = clamp(-dFL * 0.85, -0.20, 0.20);
        this.rig.steerFL.rotation.z = clamp((gFL - gFR) / Math.max(0.5, trackWidth), -0.22, 0.22);
      }
      if (this.rig.steerFR) {
        this.rig.steerFR.rotation.x = clamp(-dFR * 0.85, -0.20, 0.20);
        this.rig.steerFR.rotation.z = clamp((gFL - gFR) / Math.max(0.5, trackWidth), -0.22, 0.22);
      }

      const ribFreq = 34 + absSpeed * 1.6;
      const ribFL = cg.cFL > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq) * 0.0045 * cg.cFL * offRoadDampAbsorb : 0;
      const ribFR = cg.cFR > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 0.9) * 0.0045 * cg.cFR * offRoadDampAbsorb : 0;
      const ribRL = cg.cRL > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 1.7) * 0.0036 * cg.cRL * offRoadDampAbsorb : 0;
      const ribRR = cg.cRR > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 2.5) * 0.0036 * cg.cRR * offRoadDampAbsorb : 0;

      const rollFlexLeft = this.rollRad < 0 ? -clamp(-this.rollRad * 0.025, 0, 0.003) : 0;
      const rollFlexRight = this.rollRad > 0 ? -clamp(this.rollRad * 0.025, 0, 0.003) : 0;
      const camberLiftFL = this.spec.frontHalfTireW * Math.sin(Math.abs(camberFL)) + rollFlexLeft;
      const camberLiftFR = this.spec.frontHalfTireW * Math.sin(Math.abs(camberFR)) + rollFlexRight;
      const camberLiftRL = this.spec.rearHalfTireW * Math.sin(Math.abs(camberRL)) + rollFlexLeft;
      const camberLiftRR = this.spec.rearHalfTireW * Math.sin(Math.abs(camberRR)) + rollFlexRight;

      const tFL = dFL + ribFL + camberLiftFL + mFL;
      const tFR = dFR + ribFR + camberLiftFR + mFR;
      const tRL = dRL + ribRL + camberLiftRL + grassFlutter * 0.28 + mRL;
      const tRR = dRR + ribRR + camberLiftRR - grassFlutter * 0.28 + mRR;

      if (this.rig.suspFL) {
        this.rig.suspFL.position.y = this.rig.baseHeights.suspFL + tFL;
        this.rig.suspFL.rotation.z = camberFL;
      }
      if (this.rig.suspFR) {
        this.rig.suspFR.position.y = this.rig.baseHeights.suspFR + tFR;
        this.rig.suspFR.rotation.z = camberFR;
      }
      if (this.rig.suspRL) {
        this.rig.suspRL.position.y = this.rig.baseHeights.suspRL + tRL;
        this.rig.suspRL.rotation.z = camberRL;
      }
      if (this.rig.suspRR) {
        this.rig.suspRR.position.y = this.rig.baseHeights.suspRR + tRR;
        this.rig.suspRR.rotation.z = camberRR;
      }

      const staticPitchRad =
        this.spec.id === 'challenger'
          ? -0.015
          : this.spec.id === 'baja_buggy'
            ? 0.004
            : this.spec.id === 'porsche_911'
              ? -0.006
              : this.spec.id === 'urus'
                ? -0.004
                : -0.008;
      const staticBodyLiftY =
        this.spec.id === 'challenger'
          ? 0.021
          : this.spec.id === 'baja_buggy'
            ? 0.0
            : this.spec.id === 'porsche_911'
              ? 0.008
              : this.spec.id === 'urus'
                ? 0.010
                : 0.011;
      const bodyHeave =
        clamp(this.heaveOffset * 0.45, -0.014, 0.016) -
        clamp(Math.abs(this.pitchRad) * 0.05 + Math.abs(this.rollRad) * 0.07, 0, 0.013);
      const useRapierFullPose = this.activePhysicsEngine === 'rapier' && this.externalUseFullQuat;
      if (this.rig.bodyShell) {
        if (useRapierFullPose) {
          // Root carries the full unclamped 3D rollover/airborne quaternion so bodyShell stays neutral
          this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY;
          this.rig.bodyShell.rotation.x = staticPitchRad;
          this.rig.bodyShell.rotation.z = 0;
        } else {
          this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY + bodyHeave + bodyMicroHeave;
          this.rig.bodyShell.rotation.x = this.pitchRad + staticPitchRad + bodyMicroPitch;
          this.rig.bodyShell.rotation.z = this.rollRad + bodyMicroRoll;
        }
      }

      const bodyCornerFront = -this.pitchRad * (wheelbase * 0.5) + bodyHeave;
      const bodyCornerRear = this.pitchRad * (wheelbase * 0.5) + bodyHeave;
      this.suspOffsets[0] = (tFL - (bodyCornerFront + this.rollRad * frontHalfTrack) + this.wheelTravelM[0] * 0.25) * 1000;
      this.suspOffsets[1] = (tFR - (bodyCornerFront - this.rollRad * frontHalfTrack) + this.wheelTravelM[1] * 0.25) * 1000;
      this.suspOffsets[2] = (tRL - (bodyCornerRear + this.rollRad * rearHalfTrack) + this.wheelTravelM[2] * 0.25) * 1000;
      this.suspOffsets[3] = (tRR - (bodyCornerRear - this.rollRad * rearHalfTrack) + this.wheelTravelM[3] * 0.25) * 1000;

      // Apply visual car root transform: when Rapier rolls/flips/jumps, pivot around the REAL chassis center of mass
      // (rig.root local y=0 is at the tires, so rotating around y=0 without offsetting flips the roof underground!).
      if (useRapierFullPose) {
        const qx = this.externalFullQuat[0];
        const qy = this.externalFullQuat[1];
        const qz = this.externalFullQuat[2];
        const qw = this.externalFullQuat[3];
        // Rotate local offset (0, -bodyCenterLocalY, 0) by unit quaternion q
        const c = -this.externalBodyCenterLocalY;
        const offX = 2 * (qx * qy - qw * qz) * c;
        const offY = (1 - 2 * (qx * qx + qz * qz)) * c;
        const offZ = 2 * (qy * qz + qw * qx) * c;
        const centerWorldY = this.heaveY + this.externalBodyHeightAboveGround;
        this.rig.root.position.set(
          this.pos.x + offX,
          centerWorldY + offY,
          this.pos.z + offZ,
        );
        if (this.rig.root.rotationQuaternion) {
          this.rig.root.rotationQuaternion.set(qx, qy, qz, qw);
        }
      } else {
        this.rig.root.position.set(this.pos.x, this.heaveY, this.pos.z);
        if (this.rig.root.rotationQuaternion) {
          Quaternion.RotationYawPitchRollToRef(
            this.yaw,
            this.slopePitchRad,
            this.slopeRollRad,
            this.rig.root.rotationQuaternion,
          );
        }
      }
      void this.externalBodyOffsetY;
      void this.externalIsFlipped;

    // 8. Articulated Doors (only animate when open or closing)
    if (flags.doorsOpen || this.doorAnim > 0.001) {
      this.doorAnim = damp(this.doorAnim, flags.doorsOpen ? 1.0 : 0.0, 6.5, safeDt);
      if (this.doorAnim <= 0.001 && !flags.doorsOpen) {
        this.doorAnim = 0;
      }
      if (this.rig.doorFL) {
        this.rig.doorFL.rotation.y = -this.doorAnim * 56 * DEG2RAD;
      }
      if (this.rig.doorFR) {
        this.rig.doorFR.rotation.y = this.doorAnim * 56 * DEG2RAD;
      }
    }

    // 9. Headlights, Taillights, Brake Lights & Hazard Blinkers
    const isBraking = input.brake > 0.05 || (input.handbrake && absSpeed > 0.45);
    const hlOn = flags.headlightsOn;
    const nf = this.nightFactor;

    if (this.rig.headlightMat) {
      this.rig.headlightMat.emissiveIntensity = hlOn
        ? (this.isPlayerHeadlights
            ? 2.1 + nf * 1.7
            : 1.75 + nf * 1.45) * 0.3024
        : 0.18;
    }
    if (this.headlightFlareMesh && this.headlightFlareMat) {
      const showFlares = hlOn && !isSoftwareGl;
      this.headlightFlareMesh.isVisible = showFlares;
      if (showFlares) {
        const flareInt = (this.isPlayerHeadlights ? 1.0 : 0.85) * (0.14 + nf * 0.80) * 0.3024;
        this.headlightFlareMat.setFloat('uIntensity', flareInt);
      }
    }
    const beamNightBlend = smoothstep(0.02, 0.16, nf);
    if (this.headlightBeamMesh && this.headlightBeamMat) {
      const showBeam = hlOn && !isSoftwareGl && beamNightBlend > 0.005;
      this.headlightBeamMesh.isVisible = showBeam;
      if (showBeam) {
        const beamInt = Math.min(0.28, beamNightBlend * 0.26);
        this.headlightBeamMat.setFloat('uIntensity', beamInt);
      }
    }
    if (this.leftSpotLight && this.rightSpotLight) {
      const spotOn = hlOn && !isSoftwareGl && beamNightBlend > 0.005;
      if (spotOn) {
        const spotIntensity = (0.95 + nf * 4.45) * 0.3024 * beamNightBlend;
        this.leftSpotLight.intensity = spotIntensity;
        this.rightSpotLight.intensity = spotIntensity;
        // Adaptive range stops the headlight beam cleanly at the surface of obstacles ahead
        const targetRange = clamp(this.forwardObstacleDist + 0.4, 3.2, 132);
        this.leftSpotLight.range = targetRange;
        this.rightSpotLight.range = targetRange;
      } else {
        this.leftSpotLight.intensity = 0;
        this.rightSpotLight.intensity = 0;
      }
    }
    if (this.rig.taillightMat) {
      this.rig.taillightMat.emissiveColor.copyFrom(
        isBraking ? TAILLIGHT_BRAKE_EMISSIVE : TAILLIGHT_NORMAL_EMISSIVE,
      );
      this.rig.taillightMat.emissiveIntensity = isBraking ? 2.65 : 1.15;
    }

    const blinkOn = flags.hazardsOn && Math.floor(this.elapsed * 2.4) % 2 === 0;
    if (this.rig.markerMat) {
      this.rig.markerMat.emissiveIntensity = blinkOn ? 4.0 : flags.headlightsOn ? 1.4 : 0.3;
    }
    if (this.rig.rearMarkerMat) {
      this.rig.rearMarkerMat.emissiveIntensity = blinkOn ? 3.5 : flags.headlightsOn ? 1.2 : 0.3;
    }

    if (skipTelemetry) {
      const buf = this.telemetryBuf;
      buf.rpm = Math.round(this.rpm);
      buf.gear = this.gear;
      buf.speedKmh = Math.round(absSpeed * 3.6);
      buf.isBraking = isBraking;
      return buf;
    }

    const isParked = absSpeed < 0.15 && effectiveThrottle < 0.05 && input.brake < 0.05;
    const gearLabel = isManual
      ? this.gear === -1
        ? 'R'
        : this.gear === 0
          ? 'N'
          : String(this.gear)
      : this.gear === -1
        ? 'R'
        : isParked
          ? 'P'
          : 'D';

    if (reuseBuffer) {
      const buf = this.telemetryBuf;
      buf.speedKmh = Math.round(absSpeed * 3.6);
      buf.rpm = Math.round(this.rpm);
      buf.gear = this.gear;
      buf.gearLabel = gearLabel;
      buf.steerDeg = Math.round(centerSteerRad * RAD2DEG);
      buf.pitchDeg = Number((this.pitchRad * RAD2DEG).toFixed(1));
      buf.rollDeg = Number((this.rollRad * RAD2DEG).toFixed(1));
      buf.suspTravelMm[0] = Math.round(this.suspOffsets[0]);
      buf.suspTravelMm[1] = Math.round(this.suspOffsets[1]);
      buf.suspTravelMm[2] = Math.round(this.suspOffsets[2]);
      buf.suspTravelMm[3] = Math.round(this.suspOffsets[3]);
      buf.isBraking = isBraking;
      buf.throttle = input.throttle;
      buf.brake = input.brake;
      buf.posX = this.pos.x;
      buf.posZ = this.pos.z;
      buf.yawRad = this.yaw;
      buf.impactSpeed = this.pendingImpactSpeed;
      buf.impactLateralScrape = this.pendingImpactScrape;
      buf.lap = 1;
      buf.totalLaps = 3;
      buf.position = 1;
      buf.totalRacers = 5;
      buf.lapTimeMs = 0;
      buf.bestLapMs = null;
      buf.totalRaceMs = 0;
      buf.racePhase = 'ready';
      buf.countdownLights = 0;
      buf.raceStarted = false;
      buf.raceFinished = false;
      buf.isVictory = false;
      buf.latAccel = this.speed * this.yawRate;
      buf.isFlipped = this.isVehicleFlipped();
      buf.canRightCar = this.canRightVehicle();
      return buf;
    }

    return {
      speedKmh: Math.round(absSpeed * 3.6),
      rpm: Math.round(this.rpm),
      gear: this.gear,
      gearLabel,
      steerDeg: Math.round(centerSteerRad * RAD2DEG),
      pitchDeg: Number((this.pitchRad * RAD2DEG).toFixed(1)),
      rollDeg: Number((this.rollRad * RAD2DEG).toFixed(1)),
      suspTravelMm: [
        Math.round(this.suspOffsets[0]),
        Math.round(this.suspOffsets[1]),
        Math.round(this.suspOffsets[2]),
        Math.round(this.suspOffsets[3]),
      ],
      isBraking,
      throttle: input.throttle,
      brake: input.brake,
      posX: this.pos.x,
      posZ: this.pos.z,
      yawRad: this.yaw,
      impactSpeed: this.pendingImpactSpeed,
      impactLateralScrape: this.pendingImpactScrape,
      lap: 1,
      totalLaps: 3,
      position: 1,
      totalRacers: 5,
      lapTimeMs: 0,
      bestLapMs: null,
      totalRaceMs: 0,
      racePhase: 'ready',
      countdownLights: 0,
      raceStarted: false,
      raceFinished: false,
      isVictory: false,
      latAccel: this.speed * this.yawRate,
      npcDots: [],
      standings: [],
      isFlipped: this.isVehicleFlipped(),
      canRightCar: this.canRightVehicle(),
    };
  }
}

