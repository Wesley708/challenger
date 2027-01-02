import '@babylonjs/loaders/glTF';
import {
  AbstractMesh,
  ArcRotateCamera,
  AssetContainer,
  CascadedShadowGenerator,
  Color3,
  Color4,
  ColorCurves,
  Constants,
  DefaultRenderingPipeline,
  DepthRenderer,
  DirectionalLight,
  DynamicTexture,
  Engine,
  GlowLayer,
  HavokPlugin,
  HemisphericLight,
  ImageProcessingConfiguration,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointerEventTypes,
  Quaternion,
  Scene,
  ShaderMaterial,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import havokWasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import { loadGlbAssetContainer } from '../../utils/assets';
import { type AudioListenerState, V8SoundEngine } from '../audio/soundEngine';
import { type CollisionSparkEvent, CollisionSparksSystem } from '../effects/collisionSparks';
import { ExhaustFlamesSystem } from '../effects/exhaustFlames';
import { StreetLampLights } from '../world/streetLampLights';
import { GrandstandCrowd } from '../world/grandstandCrowd';
import { type ExhaustVehicleSource, VolumetricExhaustSmokeSystem } from '../effects/exhaustSmoke';
import { TireSmokeSystem, type TireSmokeVehicleSource } from '../effects/tireSmoke';
import { SkidMarkSystem, type SkidVehicleSource } from '../effects/skidMarks';
import { SpeedLinesSystem } from '../effects/speedLines';
import { SpeedRushSystem } from '../effects/speedRush';
import { SpeedBlurSystem } from '../effects/speedBlur';
import { VolumetricLightSystem } from '../effects/volumetricLight';
import { DragDebrisSystem } from '../effects/dragDebris';
import { VictoryConfettiSystem } from '../effects/victoryConfetti';
import { WheelMotionBlurSystem } from '../effects/wheelMotionBlur';
import {
  DEFAULT_NPC_TUNING,
  normalizeNpcTuning,
  NpcRacerManager,
  type NpcTuningConfig,
} from '../race/npcRacers';
import { createProceduralBuggyRoot } from '../vehicles/buggyProcedural';
import {
  CAR_SPECS,
  CarControlFlags,
  type CarHandlingTuning,
  CarInputState,
  type CarModelId,
  CarTelemetry,
  CarMechanicsController,
  DEFAULT_HANDLING_TUNING,
  applyCarPaintColor,
  extractCarRig,
  isCarShadowCasterMesh,
  normalizeHandlingTuning,
  type RacePhase,
  type RaceFinishSummary,
  type RaceStandingEntry,
} from '../vehicles/carMechanics';
import { createProceduralFlat6Root } from '../vehicles/flat6Procedural';
import {
  type DestructibleVehicleCollider,
  DestructibleWorldManager,
} from '../world/destructibleProps';
import {
  distToRoadXZ,
  driveSurfaceHeightAt,
  driveSurfaceHeightAtToRef,
  type DriveSurfaceSample,
  findNearestWaypointIdx,
  getCircuitLength,
  getCurvePointAt,
  getCurveTangentAt,
  getTrackProgressFromXZ,
  groundHeightAt,
  terrainBedHeightAt,
  TRACK_WAYPOINTS,
  WATER_LEVEL,
} from '../world/mapLayout';
import {
  aplicarEstiloLowPoly,
  buildDrivingWorld,
  createEmptyDayNightState,
  createSunsetEnvironmentCube,
  criarSombraContato,
  type DayNightState,
  evaluateDayNightState,
  type SkyAtmosphereController,
  type StartGantryLightsController,
} from '../world/worldMap';
import { createGroundHeightfieldBody } from '../physics/groundHeightfield';
import {
  GRAPHICS_QUALITY_PRESETS,
  type GraphicsQualityId,
  type GraphicsQualityPreset,
  type ResolvedGraphicsQuality,
  resolveGraphicsPreset,
} from './graphicsQuality';
import {
  shouldExcludeFromGlowLayer,
  shouldGlowMesh,
  syncGlowLayerMeshes,
} from './glowFilters';
import {
  freezeCarMaterials,
  freezeStaticWorld,
  normalizeSceneMaterials,
  precompileMeshes,
  precompileSubtreeShaders,
  prepareSceneShadersForRace,
} from './shaderPrecompile';
import {
  DEFAULT_ENGINE_NATIVE_PARAMS,
  type EngineNativeParams,
  normalizeEngineNativeParams,
} from '../physics/vehiclePhysicsEngine';

export type CameraPreset = 'chase' | 'hood' | 'studio' | 'suspension' | 'overview';

export interface StudioSceneCallbacks {
  onLoaded: () => void;
  onError: (msg: string) => void;
  onTelemetry: (telemetry: CarTelemetry) => void;
  onContextLost: (lost: boolean) => void;
}

export interface StudioSceneOptions {
  /** Requested graphics quality ('auto' picks a preset from the device profile). */
  graphicsQuality?: GraphicsQualityId;
  /**
   * Carros dos NPCs no campeonato por classe (npcId → carId). Quando ausente/vazio,
   * os 4 rivais usam o modelo Muscle e a spec legada de NPC (corrida rápida).
   */
  npcCarAssignments?: ReadonlyArray<{ npcId: number; carId: CarModelId }> | null;
}

export interface RenderStats {
  fps: number;
  quality: GraphicsQualityId;
  resolvedQuality: ResolvedGraphicsQuality;
  drsRatio: number;
  hardwareScaling: number;
  renderWidth: number;
  renderHeight: number;
  totalMeshes: number;
  activeMeshes: number;
  shadowsEnabled: boolean;
  shadowRefreshRate: number;
  shadowMapSize: number;
  glowEnabled: boolean;
  bloomEnabled: boolean;
}

const DRS_STEPS = [1.0, 0.92, 0.84, 0.76, 0.68, 0.6] as const;

const DEG2RAD = Math.PI / 180;
const _camTargetPos = new Vector3();
const _camLookAt = new Vector3();
const _camCurPos = new Vector3();
const _camCurTarget = new Vector3();
const _camSetPos = new Vector3();
const _camSetTarget = new Vector3();
const _heroCamPos = new Vector3();
const _heroCamTarget = new Vector3();
const _heroBlendPos = new Vector3();
const _heroBlendTarget = new Vector3();
const _camForwardSpark = new Vector3();
const _camRollMatrix = new Matrix();
const _groundSample: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const INITIAL_SUN_DIR = new Vector3(-0.65, -0.26, 0.71).normalize();
const TAILLIGHT_IDLE_RUBY = Color3.FromHexString('#b80a00');
const TAILLIGHT_BRAKE_RUBY = Color3.FromHexString('#ff1100');

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class ClassicRacingStudioScene {
  private container: HTMLElement;
  private callbacks: StudioSceneCallbacks;
  private isSoftwareGl: boolean;
  private isMobile: boolean;
  private useFxaaPipeline: boolean;
  private hardwareCores = 4;
  private graphicsQualityId: GraphicsQualityId = 'auto';
  private graphicsPreset: GraphicsQualityPreset = GRAPHICS_QUALITY_PRESETS.high;
  private shadowMapSize = 1024;
  private shadowTexelSize = 52 / 1024;
  private colorCurves: ColorCurves | null = null;
  private drsShadowThrottled = false;
  private drsShadowsDisabled = false;
  private drsGlowDisabled = false;
  private drsBloomDisabled = false;
  private canvas: HTMLCanvasElement;
  private engine: Engine;
  private scene: Scene;
  private camera: ArcRotateCamera;
  private physicsEngine: ReturnType<Scene['getPhysicsEngine']> = null;
  private pipeline: DefaultRenderingPipeline | null = null;
  private glowLayer: GlowLayer | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private shadowsRenderingActive = true;
  private hemiLight!: HemisphericLight;
  private keyLight!: DirectionalLight;
  private lightDir = INITIAL_SUN_DIR.clone();
  private lightRight = Vector3.Cross(Vector3.Up(), INITIAL_SUN_DIR).normalize();
  private lightUp = Vector3.Cross(INITIAL_SUN_DIR, Vector3.Cross(Vector3.Up(), INITIAL_SUN_DIR).normalize()).normalize();
  private lightOffset = new Vector3(68.45, 27.38, -74.77);
  private contactShadow!: Mesh;
  private contactShadowOffsetZ = 0;
  private tireContactShadows: Mesh[] = [];
  private waterTex: Texture | null = null;
  private waterBumpTex: Texture | null = null;
  private skyMat: ShaderMaterial | null = null;
  private hazeMats: ShaderMaterial[] = [];
  private skyAtmosphere: SkyAtmosphereController | null = null;
  private streetLampLights: StreetLampLights | null = null;
  private lastNpcLampMeshCount = -1;
  private grandstandCrowd: GrandstandCrowd | null = null;
  private victoryConfetti: VictoryConfettiSystem | null = null;
  private victoryCheerTimer = 0;
  private timeOfDay = 17.5;
  private targetTimeOfDay = 17.5;
  private envHourBucket = 17.5;
  private readonly dayNightState: DayNightState = createEmptyDayNightState();
  private elapsedSec = 0;

  private smokeSystem: VolumetricExhaustSmokeSystem | null = null;
  private tireSmokeSystem: TireSmokeSystem | null = null;
  private collisionSparks: CollisionSparksSystem | null = null;
  private skidMarkSystem: SkidMarkSystem | null = null;
  private speedLinesSystem: SpeedLinesSystem | null = null;
  private speedRushSystem: SpeedRushSystem | null = null;
  private speedBlurSystem: SpeedBlurSystem | null = null;
  private depthRenderer: DepthRenderer | null = null;
  private volumetricLightSystem: VolumetricLightSystem | null = null;
  private dragDebrisSystem: DragDebrisSystem | null = null;
  private exhaustFlames: ExhaustFlamesSystem | null = null;
  private prevPlayerGear = 1;
  private audioPrevPosition = 0;
  private prevPlayerRpm = 840;
  private prevPlayerThrottle = 0;
  private prevPlayerRevBlip = false;
  private playerBackfireCooldown = 0;
  private lastVisualBackfireMs = 0;
  private playerBackfireQueue: Array<{ fireAtMs: number; intensity: number }> = [];
  private playerHeatBurst = 0;

  private controller: CarMechanicsController | null = null;
  private selectedCarId: CarModelId = 'muscle';
  private pendingCarId: CarModelId = 'muscle';
  private carContainers = new Map<CarModelId, AssetContainer>();
  private readonly carPaintByCar = new Map<CarModelId, string>();
  private playerCastMeshes: AbstractMesh[] = [];
  private playerGlowExcludedMeshes: Mesh[] = [];
  private wheelMotionBlur: WheelMotionBlurSystem;
  // Reused front-axle tire offsets for the smoke/skid emitters (was 2 array-of-arrays allocations per frame).
  private readonly frontTireOffsetsBuf: [number, number, number][] = [
    [0, 0.06, 0],
    [0, 0.06, 0],
  ];
  private getFrontTireOffsetsBuf(): ReadonlyArray<readonly [number, number, number]> {
    const spec = this.controller?.spec;
    if (spec) {
      const b = this.frontTireOffsetsBuf;
      b[0][0] = -spec.frontHalfTrack;
      b[0][2] = spec.frontTireZ;
      b[1][0] = spec.frontHalfTrack;
      b[1][2] = spec.frontTireZ;
    }
    return this.frontTireOffsetsBuf;
  }
  private npcManager: NpcRacerManager | null = null;
  private readonly npcCarAssignmentsInput: ReadonlyArray<{ npcId: number; carId: CarModelId }>;
  private destructibleWorld: DestructibleWorldManager | null = null;
  private startGantryLights: StartGantryLightsController | null = null;
  private worldProximityCull: ((playerX: number, playerZ: number) => void) | null = null;
  private worldSetShadowZoneScale: ((scale: number) => void) | null = null;
  private worldSetShadowGenerator: ((next: ShadowGenerator | null) => void) | null = null;
  /** Mapa deserto (METADE B): hook opcional de atualização por frame do cenário temático */
  private updateDesertScenery: ((dt: number, elapsed: number) => void) | null = null;
  private prevPlayerX = 0;
  private prevPlayerZ = 0;
  private soundEngine = new V8SoundEngine();
  private audioDesired = true;
  private audioVolume = 100;
  private starterPlayedOnce = false;

  private cameraPreset: CameraPreset = 'chase';
  private cameraTransitionActive = false;
  private flags: CarControlFlags = {
    doorsOpen: false,
    headlightsOn: true,
    hazardsOn: false,
    transmissionMode: 'auto',
    driveMode: 'normal',
  };
  private manualHeadlightsOn = true;
  private handlingTuning: CarHandlingTuning = { ...DEFAULT_HANDLING_TUNING };
  private engineNativeParams: EngineNativeParams = { ...DEFAULT_ENGINE_NATIVE_PARAMS };
  private npcTuning: NpcTuningConfig = normalizeNpcTuning(DEFAULT_NPC_TUNING);
  private keys = new Set<string>();
  private virtualInput: Partial<CarInputState> = {};
  private readonly rawInputBuf: CarInputState = {
    throttle: 0,
    brake: 0,
    steerInput: 0,
    handbrake: false,
    revBlip: false,
    slipstreamDraft: 0,
  };

  private frameId = 0;
  private lastTickMs = 0;
  private disposed = false;
  private lateShaderWarmTimer = 0;
  private readonly lateShaderWarmMeshes = new Set<AbstractMesh>();
  private lastTelemetryEmit = 0;
  private lastEmittedPhase: RacePhase = 'ready';
  private lastEmittedLights = 0;
  private lastEmittedSteerSign = 0;
  private lastEmittedThrottleActive = false;
  private lastEmittedBrakeActive = false;
  private lastEmittedCanRight = false;
  private lastLivePosition = 1;
  private cachedStandings: RaceStandingEntry[] = [];
  private exhaustSourcesBuf: ExhaustVehicleSource[] = [];
  private tireSourcesBuf: TireSmokeVehicleSource[] = [];
  private skidSourcesBuf: SkidVehicleSource[] = [];
  private destructibleVehiclesBuf: DestructibleVehicleCollider[] = [];
  private prevCarY = groundHeightAt(0, 0);
  private camFollowYaw = 0;
  private camStableYaw = 0;
  private camRolloverBlend = 0;
  private autoOffTrackTimer = 0;
  private autoBelowTrackTimer = 0;
  private autoStuckOutTimer = 0;
  private autoRecoverCooldown = 0;
  private cameraYawLag = 0;
  private camLatOffset = 0;
  private camAccelOffset = 0;
  private camImpactShake = 0;
  private camImpactSide = 0;
  private camShakePhase = 0;
  private bodyScrapeSparkCooldown = 0;
  private bodyScrapeSmokeCooldown = 0;
  private readonly bodyScrapeSparkBuf: CollisionSparkEvent = {
    active: true,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    normalX: 0,
    normalZ: 0,
    carVx: 0,
    carVz: 0,
    deltaV: 0,
    scrapeFactor: 1,
  };
  private camTrackVibPhase = 0;
  private camRoadVibPhase = 0;
  private camAeroPhase = 0;
  private camAeroPhase2 = 0;
  private camShiftKick = 0;
  private prevCamGear = 1;
  private prevCamCarPos = new Vector3();
  private hasPrevCamCarPos = false;
  private cameraControlAttached = false;
  private chaseOrbitYaw = 0;
  private chaseOrbitYawSmooth = 0;
  private chaseOrbitPitch = 0;
  private chaseOrbitPitchSmooth = 0;
  private chaseOrbitZoom = 0;
  private chaseOrbitZoomSmooth = 0;
  private chaseOrbitPointerId: number | null = null;
  private chaseOrbitLastX = 0;
  private chaseOrbitLastY = 0;
  /** Câmera de apresentação da largada (ready) + blend suave para a chase no countdown. */
  private preRaceCamMode: 'hero' | 'blend' | 'chase' = 'chase';
  private preRaceHeroTime = 0;
  private preRaceFromValid = false;
  private preRaceFromPos = new Vector3();
  private preRaceFromTarget = new Vector3();
  private prevListenerCamX = 0;
  private prevListenerCamY = 2.0;
  private prevListenerCamZ = -5.5;
  private hasPrevListenerCam = false;
  private audioListenerBuf: AudioListenerState = {
    posX: 0,
    posY: 2.0,
    posZ: -5.5,
    fwdX: 0,
    fwdY: 0,
    fwdZ: 1,
    vx: 0,
    vy: 0,
    vz: 0,
  };
  private readonly effectiveInputBuf: CarInputState = {
    throttle: 0,
    brake: 0,
    steerInput: 0,
    handbrake: false,
    revBlip: false,
    slipstreamDraft: 0,
  };
  private readonly autopilotFlagsBuf: CarControlFlags = {
    doorsOpen: false,
    headlightsOn: true,
    hazardsOn: false,
    transmissionMode: 'auto',
    driveMode: 'sport',
  };
  private readonly npcPlayerCtxBuf = { x: 0, z: 0, speed: 0 };
  private readonly gantryTelemetryBuf: {
    lapTimeMs: number;
    totalRaceMs: number;
    bestLapMs: number | null;
    lap: number;
    totalLaps: number;
    position: number;
    totalRacers: number;
    speedKmh: number;
    raceFinished: boolean;
  } = {
    lapTimeMs: 0,
    totalRaceMs: 0,
    bestLapMs: null,
    lap: 1,
    totalLaps: 3,
    position: 1,
    totalRacers: 5,
    speedKmh: 0,
    raceFinished: false,
  };
  private latestInput: CarInputState = {
    throttle: 0,
    brake: 0,
    steerInput: 0,
    handbrake: false,
    revBlip: false,
  };
  private latestDt = 1 / 60;
  private latestTelemetry: CarTelemetry | null = null;

  private readonly totalLaps = 3;
  private racePhase: RacePhase = 'ready';
  private countdownElapsed = 0;
  private litRedLights = 0;
  private greenFlashTimer = 0;
  private raceStarted = false;
  private raceStartMs = 0;
  private lapStartMs = 0;
  private bestLapMs: number | null = null;
  private lastCompletedLapMs = 0;
  private totalRaceMs = 0;
  private playerCompletedLaps = 0;
  private playerPrevProgress = 0;
  private playerCheckpointMask = 0;
  private playerWpIdx = 0;
  private raceFinished = false;
  private raceFinishRecorded = false;
  private finalPosition = 1;
  private isVictory = false;
  private finishSummary: RaceFinishSummary | null = null;
  private startPosition = 3;
  private finalLapTracking = false;
  private ledFinalLap = false;
  private npcLapStartMs = new Map<number, number>();
  private npcBestLapMs = new Map<number, number>();
  private npcLapFloor = new Map<number, number>();
  private paused = false;
  private pauseStartedMs = 0;
  private lastGantryChronoDrawMs = 0;
  private drsRatio = 1;
  private drsWarmupSec = 1.6;
  private drsCooldownSec = 0;
  private drsAvgFrameMs = 16.67;
  private drsLowPerfSec = 0;
  private drsStepsCache: number[] = [];
  private drsHighPerfSec = 0;

  constructor(container: HTMLElement, callbacks: StudioSceneCallbacks, options: StudioSceneOptions = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    const ua = navigator.userAgent;
    const uaMobile = /Mobi|Android|iPhone|iPad|Tablet|Mobile/i.test(ua);
    const coarsePointer =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    // Narrow desktop windows are NOT phones: only treat as mobile when the device itself is touch-first.
    this.isMobile = uaMobile || (coarsePointer && Math.min(window.innerWidth, window.innerHeight) < 900);
    this.hardwareCores = Math.max(1, navigator.hardwareConcurrency || 4);
    this.npcCarAssignmentsInput = options.npcCarAssignments ?? [];
    this.graphicsQualityId = options.graphicsQuality ?? 'auto';
    this.graphicsPreset = resolveGraphicsPreset(this.graphicsQualityId, {
      softwareGl: this.isSoftwareGl,
      mobile: this.isMobile,
      cores: this.hardwareCores,
    });
    this.shadowMapSize = this.graphicsPreset.shadowMapSize;

    // Post-processing pipeline: always on hardware GL; on software GL only when the user
    // explicitly picks a higher preset (automatic mode stays on the zero-effect path).
    this.useFxaaPipeline = !this.isSoftwareGl || this.graphicsPreset.id !== 'performance';
    const useNativeAntialias = !this.useFxaaPipeline;

    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.touchAction = 'none';
    this.canvas.style.outline = 'none';
    container.appendChild(this.canvas);

    this.engine = new Engine(this.canvas, useNativeAntialias, {
      preserveDrawingBuffer: false,
      stencil: false,
      antialias: useNativeAntialias,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false,
    });

    // Guard against WebGL2 drivers (e.g. ANGLE/Metal/SwiftShader with GL_MAX_VERTEX_UNIFORM_BUFFERS <= 15)
    // where multi-light PBR shaders with MaterialPlugins can exceed vertex UBO block limits.
    const rawGl = (this.engine as unknown as { _gl?: WebGL2RenderingContext })._gl;
    const maxVertexUbos =
      rawGl && 'MAX_VERTEX_UNIFORM_BLOCKS' in rawGl
        ? Number(rawGl.getParameter(rawGl.MAX_VERTEX_UNIFORM_BLOCKS) || 0)
        : 0;
    if (this.isSoftwareGl || (maxVertexUbos > 0 && maxVertexUbos <= 16)) {
      this.engine.disableUniformBuffers = true;
    }

    this.drsRatio = 1;
    this.engine.setHardwareScalingLevel(this.getBaseHardwareScalingLevel());
    this.engine.doNotHandleContextLost = false;

    this.scene = new Scene(this.engine);
    this.wheelMotionBlur = new WheelMotionBlurSystem(this.scene);
    this.scene.useRightHandedSystem = true;
    this.scene.skipPointerMovePicking = true;
    this.scene.clearColor = new Color4(0.76, 0.62, 0.50, 1);

    // --- SEM NÉVOA/PERSPECTIVA AÉREA: céu e montanhas nítidos (pedido do usuário) ---
    this.scene.fogMode = Scene.FOGMODE_NONE;
    this.scene.fogColor = Color3.FromHexString('#9fb2c8');
    this.scene.fogDensity = 0;

    this.scene.environmentTexture = createSunsetEnvironmentCube(
      this.scene,
      this.isMobile || this.isSoftwareGl,
      this.timeOfDay,
    );
    this.envHourBucket = this.timeOfDay;
    this.scene.environmentIntensity = 0.32;

    // --- TONE MAPPING E PÓS-PROCESSAMENTO NATIVO ---
    this.scene.imageProcessingConfiguration.toneMappingEnabled = true;
    this.scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    this.scene.imageProcessingConfiguration.exposure = 1.03;
    this.scene.imageProcessingConfiguration.contrast = 1.04;
    this.scene.imageProcessingConfiguration.vignetteEnabled = false;

    const startY = groundHeightAt(0, 0);
    this.camera = new ArcRotateCamera(
      'mainCamera',
      -Math.PI * 0.5,
      1.24,
      5.4,
      new Vector3(0, startY + 1.35, 12.0),
      this.scene,
    );
    this.camera.fov = 0.82;
    this.camera.minZ = 0.15;
    this.camera.maxZ = 3400;
    this.camera.lowerRadiusLimit = 2.0;
    this.camera.upperRadiusLimit = 65.0;
    this.camera.lowerBetaLimit = 0.15;
    this.camera.upperBetaLimit = Math.PI * 0.58;
    this.camera.panningSensibility = 0;
    this.camera.inertia = this.isSoftwareGl ? 0 : 0.85;
    this.camera.angularSensibilityX = 850;
    this.camera.angularSensibilityY = 850;
    this.camera.wheelPrecision = 20;
    this.camera.setPosition(new Vector3(0, startY + 1.82, -5.3));
    this.camera.setTarget(new Vector3(0, startY + 1.35, 12.0));
    this.updateCanvasCursor();

    const baseGetViewMatrix = (
      this.camera as unknown as { _getViewMatrix: () => Matrix }
    )._getViewMatrix.bind(this.camera);
    (this.camera as unknown as { _getViewMatrix: () => Matrix })._getViewMatrix = () => {
      const view = baseGetViewMatrix();
      const rz = this.camera.rotation.z;
      if (Math.abs(rz) > 1e-5) {
        Matrix.RotationZToRef(rz, _camRollMatrix);
        view.multiplyToRef(_camRollMatrix, view);
      }
      return view;
    };

    this.scene.onPointerObservable.add((pointerInfo) => {
      if (pointerInfo.type === PointerEventTypes.POINTERDOWN) {
        this.cameraTransitionActive = false;
      }
    });

    this.bindEvents();
    if (import.meta.env.DEV) {
      // Dev-only handle used by measurement tooling to inspect/drive the live studio (e.g. skip countdown).
      (globalThis as unknown as { __dbgStudio?: unknown }).__dbgStudio = this;
    }
    void this.initAsync();
  }

  private async initAsync() {
    try {
      // 1. Load & initialize Havok WASM physics engine
      const hk = await HavokPhysics({ locateFile: () => havokWasmUrl });
      if (this.disposed) return;

      const physicsPlugin = new HavokPlugin(false, hk);
      physicsPlugin.setVelocityLimits(180, 40);
      this.scene.enablePhysics(new Vector3(0, -9.81, 0), physicsPlugin);
      const physicsEngine = this.scene.getPhysicsEngine() ?? null;
      this.physicsEngine = physicsEngine;
      if (physicsEngine) {
        physicsEngine.setTimeStep(1 / 60);
      }

      // --- 3. ILUMINAÇÃO DINÂMICA (PÔR DO SOL NA ABERTURA 17:30) ---
      this.scene.requireLightSorting = true;
      const hemi = new HemisphericLight('hemiLight', new Vector3(0, 1, 0), this.scene);
      hemi.diffuse = Color3.FromHexString('#8b9eb8');
      hemi.groundColor = Color3.FromHexString('#3e3d3a');
      hemi.intensity = 0.66;
      hemi.renderPriority = 9;
      this.hemiLight = hemi;

      this.keyLight = new DirectionalLight('sunLight', this.lightDir.clone(), this.scene);
      this.keyLight.position = this.lightOffset.clone();
      this.keyLight.diffuse = Color3.FromHexString('#f5be82');
      this.keyLight.specular = Color3.FromHexString('#ffe0b5');
      this.keyLight.intensity = 2.15;
      this.keyLight.renderPriority = 10;
      this.keyLight.autoUpdateExtends = false;
      this.keyLight.shadowOrthoScale = 0;
      const shadowHalfSpan = this.graphicsPreset.shadowHalfSpan;
      this.keyLight.shadowMinZ = 25;
      this.keyLight.shadowMaxZ = 195 + Math.max(0, shadowHalfSpan - 26) * 1.5;
      this.keyLight.orthoLeft = -shadowHalfSpan;
      this.keyLight.orthoRight = shadowHalfSpan;
      this.keyLight.orthoTop = shadowHalfSpan;
      this.keyLight.orthoBottom = -shadowHalfSpan;

      if (!this.isSoftwareGl || this.graphicsPreset.shadows) {
        this.shadowGenerator = this.createConfiguredShadowGenerator(this.graphicsPreset);
      }

      // 3. Build 3.7 km circuit, bridge, terrain, landmarks & Havok static colliders
      const hwMaxAniso = Math.max(1, this.engine.getCaps?.().maxAnisotropy ?? 4);
      const maxAniso = Math.min(this.graphicsPreset.maxAnisotropy, hwMaxAniso);
      const world = buildDrivingWorld(
        this.scene,
        maxAniso,
        this.isMobile,
        this.isSoftwareGl,
        this.shadowGenerator,
      );
      this.destructibleWorld = world.destructibleWorld;
      // 4. Static collision floor (heightfield) for rollover/crash physics:
      //    road, curbs, bridge, terrain and seabed sampled from the analytic
      //    drive surface — the chassis tumbles on exactly what the wheels see.
      createGroundHeightfieldBody(this.scene);
      this.startGantryLights = world.startGantryLights;
      this.worldProximityCull = world.updateProximityCulling;
      this.worldSetShadowZoneScale = world.setShadowZoneScale;
      this.worldSetShadowGenerator = world.setShadowGenerator;
      this.worldSetShadowZoneScale(this.graphicsPreset.shadowZoneScale);
      this.updateDesertScenery = world.updateDesertScenery ?? null;
      this.startGantryLights.setState('ready', 0, false, {
        lapTimeMs: 0,
        totalRaceMs: 0,
        bestLapMs: null,
        lap: 1,
        totalLaps: this.totalLaps,
        position: 1,
        totalRacers: 5,
        speedKmh: 0,
        raceFinished: false,
      });
      this.waterTex = world.waterTex;
      this.waterBumpTex = world.waterBumpTex;
      this.skyMat = world.skyMat;
      this.hazeMats = world.hazeMats;
      this.skyAtmosphere = world.skyAtmosphere;
      this.streetLampLights = world.streetLampLights;
      this.grandstandCrowd = new GrandstandCrowd(this.scene);
      this.applyDayNightCycle(true);
      if (this.shadowGenerator) {
        for (const caster of world.shadowCasters) {
          this.shadowGenerator.addShadowCaster(caster, false);
        }
      }

      // Garante que nenhuma malha do cenário ou dos carros renderize contornos/arestas pretas
      for (const m of this.scene.meshes) {
        m.isPickable = false;
        if (typeof m.disableEdgesRendering === 'function') {
          m.disableEdgesRendering();
        }
      }
      this.scene.onNewMeshAddedObservable.add((m) => {
        m.isPickable = false;
        if (typeof m.disableEdgesRendering === 'function') {
          m.disableEdgesRendering();
        }
        const lower = (m.name || '').toLowerCase();
        if (lower.includes('creaselines')) {
          m.dispose();
          return;
        }
        if (this.glowLayer && shouldExcludeFromGlowLayer(m)) {
          this.glowLayer.addExcludedMesh(m);
        }
      });

      // --- 7. SOMBRA DE CONTATO NO CHÃO (BLOB SHADOW) ---
      this.contactShadow = criarSombraContato(this.scene, 2.78, 5.6);
      this.contactShadow.position.set(0, 0.02, 0);
      this.contactShadow.rotationQuaternion = Quaternion.Identity();

      // --- 7b. SOMBRAS DE CONTATO POR PNEU (4 manchas escuras e justas sob cada roda) ---
      // Reforçam a leitura de "pneu plantado" (a mancha única do corpo é larga e suave).
      {
        const size = 64;
        const tex = new DynamicTexture('tireContactShadowTex', size, this.scene, true);
        const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
        ctx.clearRect(0, 0, size, size);
        const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 2, size * 0.5, size * 0.5, size * 0.5);
        grad.addColorStop(0.0, 'rgba(0,0,0,0.96)');
        grad.addColorStop(0.46, 'rgba(0,0,0,0.84)');
        grad.addColorStop(0.76, 'rgba(0,0,0,0.36)');
        grad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
        tex.hasAlpha = true;
        tex.anisotropicFilteringLevel = 4;
        tex.update(true);

        const mat = new StandardMaterial('tireContactShadowMat', this.scene);
        mat.diffuseTexture = tex;
        mat.useAlphaFromDiffuseTexture = true;
        mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
        mat.diffuseColor = Color3.Black();
        mat.emissiveColor = Color3.Black();
        mat.specularColor = Color3.Black();
        mat.disableLighting = true;
        mat.disableDepthWrite = true;
        mat.backFaceCulling = false;
        mat.zOffset = 0;
        mat.zOffsetUnits = -8;

        for (let i = 0; i < 4; i++) {
          const patch = MeshBuilder.CreateGround(
            `tireContactShadow_${i}`,
            { width: 1, height: 1 },
            this.scene,
          );
          patch.material = mat;
          patch.isPickable = false;
          patch.receiveShadows = false;
          patch.rotationQuaternion = Quaternion.Identity();
          patch.isVisible = false;
          this.tireContactShadows.push(patch);
        }
      }

      // 5. Volumetric GLSL exhaust/body-scrape smoke (player + rivals)
      this.smokeSystem = new VolumetricExhaustSmokeSystem(
        this.scene,
        maxAniso,
        this.isMobile,
        this.isSoftwareGl,
      );

      // 5b. Fumaça/poeira de pneu ciente do solo e da física (pools + thin instances)
      this.tireSmokeSystem = new TireSmokeSystem(this.scene, this.isMobile, this.isSoftwareGl);
      if (import.meta.env.DEV) {
        (window as unknown as { __tireSmokeFx?: unknown }).__tireSmokeFx = {
          getStats: () => this.tireSmokeSystem?.getDebugStats() ?? null,
          reset: () => this.tireSmokeSystem?.reset(),
          getTelemetry: () => {
            const c = this.controller;
            if (!c) return null;
            return {
              speed: c.speed,
              latVel: c.latVel,
              frontLatSlip: c.tireFrontLatSlip,
              rearLatSlip: c.tireRearLatSlip,
              frontLongSlip: c.tireFrontLongSlip,
              rearLongSlip: c.tireRearLongSlip,
              frontGripUse: c.tireFrontGripUse,
              rearGripUse: c.tireRearGripUse,
              wheelspinRaw: c.tireWheelspinRaw,
              brakeLock: c.tireBrakeLock,
              handbrakeLock: c.tireHandbrakeLock,
              offRoad: c.surfaceOffRoad,
              curb: c.surfaceCurb,
            };
          },
        };
      }

      // 8. Emissive collision & barrier-scrape sparks with gravity
      this.collisionSparks = new CollisionSparksSystem(
        this.scene,
        this.isMobile,
        this.isSoftwareGl,
      );

      // 7. Persistent dynamic asphalt tire skid marks (18s lifetime)
      this.skidMarkSystem = new SkidMarkSystem(
        this.scene,
        this.isMobile,
        this.isSoftwareGl,
      );

      // 3. Real 3D airborne particles (> 150 km/h) + peripheral speed atmosphere + drag debris
      this.speedLinesSystem = new SpeedLinesSystem(this.scene, this.isMobile, this.isSoftwareGl);
      this.speedRushSystem = new SpeedRushSystem(this.scene);
      this.dragDebrisSystem = new DragDebrisSystem(this.scene, this.isMobile, this.isSoftwareGl);
      if (import.meta.env.DEV) {
        // DEV-only handle for inspecting/tuning the speed FX from the console.
        (window as unknown as { __rushFx?: unknown }).__rushFx = {
          speedRush: this.speedRushSystem,
          speedLines: this.speedLinesSystem,
          dragDebris: this.dragDebrisSystem,
        };
      }
      // 4. Layered additive exhaust flames + embers + pooled point lights (backfire)
      this.exhaustFlames = new ExhaustFlamesSystem(
        this.scene,
        this.isMobile,
        this.isSoftwareGl,
      );

      // --- 5 & 6. GLOW LAYER LEVE + PIPELINE DE PÓS-PROCESSAMENTO (características via preset de qualidade) ---
      if (this.useFxaaPipeline) {
        const supportsHalfFloat = Boolean(this.engine.getCaps().textureHalfFloatRender);
        this.glowLayer = new GlowLayer('glow', this.scene, {
          mainTextureFixedSize: 512,
          blurKernelSize: 8,
          mainTextureSamples: 1,
          mainTextureType: supportsHalfFloat
            ? Constants.TEXTURETYPE_HALF_FLOAT
            : Constants.TEXTURETYPE_UNSIGNED_BYTE,
        });
        this.glowLayer.intensity = 0.32;
        this.glowLayer.customEmissiveColorSelector = (mesh, _subMesh, material, result) => {
          if (
            !mesh.isEnabled() ||
            !mesh.isVisible ||
            (!(material instanceof PBRMaterial) && !(material instanceof StandardMaterial))
          ) {
            result.set(0, 0, 0, 1);
            return;
          }
          const ec = material.emissiveColor;
          const hasEmissiveColor = Boolean(ec && (ec.r > 0.001 || ec.g > 0.001 || ec.b > 0.001));
          const hasEmissiveTexture = Boolean(material.emissiveTexture);
          if (!hasEmissiveColor && !hasEmissiveTexture) {
            result.set(0, 0, 0, 1);
            return;
          }
          if (!shouldGlowMesh(mesh)) {
            result.set(0, 0, 0, 1);
            return;
          }
          const intensity = material instanceof PBRMaterial ? (material.emissiveIntensity ?? 1) : 1;
          if (hasEmissiveColor) {
            result.set(ec.r * intensity, ec.g * intensity, ec.b * intensity, material.alpha);
            return;
          }
          result.set(intensity, intensity, intensity, material.alpha);
        };
        syncGlowLayerMeshes(this.glowLayer, this.scene);

        this.pipeline = new DefaultRenderingPipeline(
          'studioPipeline',
          supportsHalfFloat,
          this.scene,
          [this.camera],
          false,
        );
        this.pipeline.samples = 1;
        this.pipeline.prepare();
        this.pipeline.automaticBuild = true;
      }

      // Depth buffer for subtle depth-aware distant atmospheric softening ("embaçado" in the far field)
      const caps = this.engine.getCaps();
      if (!this.isSoftwareGl && (caps.textureHalfFloatRender || caps.textureFloatRender)) {
        this.depthRenderer = this.scene.enableDepthRenderer(
          this.camera,
          false,
          false,
          Texture.BILINEAR_SAMPLINGMODE,
        );
        this.depthRenderer.enabled = false;
      }

      // Volumetric sun/moon god-rays + depth-aware atmospheric haze (before speed blur)
      this.volumetricLightSystem = new VolumetricLightSystem(
        this.engine,
        this.camera,
        this.isMobile,
        this.isSoftwareGl,
      );
      this.syncAtmosphericEffects();

      // Radial screen-edge speed blur (attached after pipeline so tone mapping & bloom stay clean)
      this.speedBlurSystem = new SpeedBlurSystem(
        this.engine,
        this.camera,
        this.isMobile,
        this.isSoftwareGl,
      );
      if (import.meta.env.DEV) {
        const fx = (window as unknown as { __rushFx?: Record<string, unknown> }).__rushFx;
        if (fx) {
          fx.volumetricLight = this.volumetricLightSystem;
          fx.speedBlur = this.speedBlurSystem;
        }
      }

      // 7. Load Muscle 1970 GLB (used by rival AI) + default player car
      const muscleGlb = CAR_SPECS.muscle.glbPath;
      if (!muscleGlb) {
        throw new Error('Muscle GLB path missing');
      }
      const container = await loadGlbAssetContainer(muscleGlb, this.scene);
      if (this.disposed) {
        container.dispose();
        return;
      }
      this.carContainers.set('muscle', container);

      const startCarId: CarModelId = 'muscle' as CarModelId;
      const startGlb = CAR_SPECS[startCarId].glbPath;
      let playerContainer = container;
      if (startGlb) {
        playerContainer = await loadGlbAssetContainer(startGlb, this.scene);
        if (this.disposed) {
          playerContainer.dispose();
          container.dispose();
          return;
        }
        this.carContainers.set(startCarId, playerContainer);
      }
      this.mountPlayerCar(startCarId, playerContainer);

      // Campeonato por classe: carrega os GLBs dos carros sorteados para os NPCs.
      const resolvedNpcAssignments: Array<{
        npcId: number;
        carId: CarModelId;
        container: AssetContainer;
      }> = [];
      if (this.npcCarAssignmentsInput.length > 0) {
        const npcContainers = new Map<CarModelId, AssetContainer>();
        npcContainers.set('muscle', container);
        for (const assignment of this.npcCarAssignmentsInput) {
          let npcContainer = npcContainers.get(assignment.carId);
          if (!npcContainer) {
            const glb = CAR_SPECS[assignment.carId]?.glbPath;
            if (!glb) continue;
            npcContainer = await loadGlbAssetContainer(glb, this.scene);
            if (this.disposed) {
              npcContainer.dispose();
              return;
            }
            npcContainers.set(assignment.carId, npcContainer);
          }
          resolvedNpcAssignments.push({
            npcId: assignment.npcId,
            carId: assignment.carId,
            container: npcContainer,
          });
        }
      }
      this.npcManager = new NpcRacerManager(
        this.scene,
        container,
        this.shadowGenerator,
        this.isSoftwareGl,
        this.npcTuning,
        resolvedNpcAssignments.length > 0 ? resolvedNpcAssignments : null,
      );
      syncGlowLayerMeshes(this.glowLayer, this.scene);
      this.applyAlphaQualitySettings();

      const startProg = getTrackProgressFromXZ(0, 0);
      this.playerWpIdx = startProg.wpIdx;
      this.playerPrevProgress = startProg.progress;

      // Hook post-Havok sync inside Babylon's exact frame order (BEFORE draw & camera!)
      this.scene.onAfterPhysicsObservable.add(() => {
        this.onAfterPhysicsStep();
      });

      // Update lower gantry chronometer texture in scene render loop (~50ms throttle for mobile FPS)
      this.scene.onBeforeRenderObservable.add(() => {
        this.updateGantryChronoOnRender();
      });

      if (this.audioDesired) {
        this.toggleAudio(true);
      }
      this.applyGraphicsQuality();
      // Warm every material/mesh variant (world, cars, pooled effects) while the loading overlay
      // is still up, then freeze static world materials/transforms. This removes mid-race shader
      // compiles and keeps lights/defines stable across day/night and car switches.
      await prepareSceneShadersForRace(this.scene, { batchSize: 8 });
      if (this.disposed) return;
      this.startupShaderWarmStarted = true;
      this.installLateShaderWarming();
      this.callbacks.onLoaded();
      this.startLoop();
    } catch (err) {
      if (!this.disposed) {
        console.error('Failed to initialize Babylon + Havok scene:', err);
        this.callbacks.onError('Falha ao inicializar o motor 3D e física Havok.');
      }
    }
  }

  /**
   * Devolve o carro ao circuito automaticamente se ele cair fora da pista
   * (ponte/buraco/barranco, mar, muito longe do corredor ou preso fora da pista).
   */
  private checkAutoRecoverToTrack(dt: number): void {
    const ctrl = this.controller;
    if (!ctrl) return;
    if (this.racePhase !== 'racing' || this.raceFinished || this.paused) {
      this.autoOffTrackTimer = 0;
      this.autoBelowTrackTimer = 0;
      this.autoStuckOutTimer = 0;
      return;
    }
    if (this.autoRecoverCooldown > 0) {
      this.autoRecoverCooldown = Math.max(0, this.autoRecoverCooldown - dt);
      return;
    }
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    const pos = ctrl.pos;
    const roadDist = distToRoadXZ(pos.x, pos.z);
    const wpIdx = findNearestWaypointIdx(pos.x, pos.z);
    const wp = TRACK_WAYPOINTS[wpIdx];
    let fellBelowTrack = false;
    if (wp) {
      const trackY = driveSurfaceHeightAt(wp.x, wp.z).y;
      const chassisY = ctrl.chassisBaseY;
      fellBelowTrack =
        chassisY < trackY - 2.2 ||
        chassisY < WATER_LEVEL - 0.35 ||
        Math.abs(pos.x - wp.x) > 80 ||
        Math.abs(pos.z - wp.z) > 80;
    }
    // Perímetro de proteção atual fica a baseRunoffOff ≈ 17,75 m do centro da pista
    // (ROAD_WIDTH/2 + 6.5 + BARRIER_BACK_SHIFT). O limite de auto-retorno precisa ficar
    // além da face interna da cerca + largura do carro (~16,5 m), senão aproximar/encostar
    // na cerca dispara teleporte indevido para o centro da pista.
    const inPitZone = Math.abs(pos.x) < 35 && pos.z > -62 && pos.z < 68;
    const outOfCorridorLimit = inPitZone ? 36.0 : 20.5;
    const leftCorridor = roadDist > outOfCorridorLimit;
    const stuckOffTrack =
      roadDist > outOfCorridorLimit &&
      Math.abs(ctrl.speed) < 2.2 &&
      Math.abs(ctrl.latVel) < 2.2 &&
      !ctrl.isVehicleAirborne();
    this.autoBelowTrackTimer = fellBelowTrack ? this.autoBelowTrackTimer + safeDt : 0;
    this.autoOffTrackTimer = leftCorridor ? this.autoOffTrackTimer + safeDt : 0;
    this.autoStuckOutTimer = stuckOffTrack ? this.autoStuckOutTimer + safeDt : 0;
    if (
      this.autoBelowTrackTimer > 0.2 ||
      this.autoOffTrackTimer > 0.9 ||
      this.autoStuckOutTimer > 3.0
    ) {
      if (this.recoverToTrack()) {
        this.autoOffTrackTimer = 0;
        this.autoBelowTrackTimer = 0;
        this.autoStuckOutTimer = 0;
        this.autoRecoverCooldown = 1.2;
      }
    }
  }

  private onAfterPhysicsStep() {
    if (!this.controller || this.disposed) return;

    const dt = this.latestDt;
    const input = this.latestInput;
    const now = performance.now();

    const effectiveFlags = this.raceFinished ? this.autopilotFlagsBuf : this.flags;
    this.controller.setForwardObstacleDistance(132);
    this.checkAutoRecoverToTrack(dt);
    const telemetry = this.controller.postPhysicsSync(dt, input, effectiveFlags, this.isSoftwareGl, false, true);
    const tailMat = this.controller.rig.taillightMat;
    if (tailMat) {
      const braking = telemetry.isBraking || input.brake > 0.05;
      tailMat.emissiveColor.copyFrom(braking ? TAILLIGHT_BRAKE_RUBY : TAILLIGHT_IDLE_RUBY);
      tailMat.emissiveIntensity = braking ? 2.65 : 1.15;
    }
    this.npcManager?.postPhysicsSync(dt);

    const phaseChanged =
      this.racePhase !== this.lastEmittedPhase ||
      this.litRedLights !== this.lastEmittedLights;
    const steerSign = telemetry.steerDeg > 2 ? 1 : telemetry.steerDeg < -2 ? -1 : 0;
    const throttleAct = telemetry.throttle > 0.05;
    const brakeAct = telemetry.brake > 0.05;
    const controlsChanged =
      steerSign !== this.lastEmittedSteerSign ||
      throttleAct !== this.lastEmittedThrottleActive ||
      brakeAct !== this.lastEmittedBrakeActive ||
      Boolean(telemetry.canRightCar) !== this.lastEmittedCanRight;
    const isIdleReady =
      this.racePhase === 'ready' &&
      telemetry.speedKmh === 0 &&
      Math.abs(telemetry.steerDeg) < 0.5 &&
      !throttleAct &&
      !brakeAct;
    const emitIntervalMs = isIdleReady && this.cachedStandings.length > 0 ? 250 : 50;
    const willEmitTelemetry =
      phaseChanged || controlsChanged || now - this.lastTelemetryEmit >= emitIntervalMs;

    if (this.npcManager) {
      const progInfo = this.npcManager.getProgressFromXZ(
        this.controller.pos.x,
        this.controller.pos.z,
        this.playerWpIdx,
      );
      this.playerWpIdx = progInfo.wpIdx;
      const rawU = progInfo.progress;

      if (this.playerPrevProgress > 0.9 && rawU < 0.15 && this.playerCheckpointMask === 0b111) {
        const lapMs = this.lapStartMs > 0 ? now - this.lapStartMs : 0;
        this.lapStartMs = now;
        this.lastCompletedLapMs = lapMs;
        let isBestLap = false;
        if (lapMs > 5000 && (this.bestLapMs === null || lapMs < this.bestLapMs)) {
          this.bestLapMs = lapMs;
          isBestLap = true;
        }
        this.playerCompletedLaps += 1;
        this.playerCheckpointMask = 0;
        if (this.playerCompletedLaps === this.totalLaps - 1) {
          this.finalLapTracking = true;
          this.ledFinalLap = false;
        }

        if (this.playerCompletedLaps >= this.totalLaps && !this.raceFinished) {
          this.raceFinished = true;
          this.totalRaceMs = this.raceStartMs > 0 ? now - this.raceStartMs : 0;
        } else if (!this.raceFinished) {
          this.soundEngine.playLapChime(false);
          if (isBestLap) {
            this.soundEngine.triggerWorldLapEvent('best');
          }
          if (this.playerCompletedLaps === this.totalLaps - 1) {
            this.soundEngine.triggerWorldLapEvent('final');
          }
        }
      } else if (this.playerCompletedLaps === 0 && this.playerPrevProgress > 0.9 && rawU < 0.15) {
        this.playerCheckpointMask = 0;
        this.soundEngine.triggerWorldLapEvent('finishLine');
      }
      if (rawU >= 0.2 && rawU < 0.45) this.playerCheckpointMask |= 0b001;
      if (rawU >= 0.45 && rawU < 0.7 && (this.playerCheckpointMask & 0b001)) {
        this.playerCheckpointMask |= 0b010;
      }
      if (rawU >= 0.7 && (this.playerCheckpointMask & 0b010)) {
        this.playerCheckpointMask |= 0b100;
      }
      this.playerPrevProgress = rawU;

      const signedU =
        this.playerCompletedLaps === 0 && this.playerCheckpointMask === 0 && rawU > 0.9
          ? rawU - 1
          : rawU;
      const playerTotalProg = this.playerCompletedLaps + signedU;

      const needsStandingsUpdate = this.raceFinished
        ? !this.raceFinishRecorded
        : willEmitTelemetry || this.cachedStandings.length === 0;

      let npcDots = this.latestTelemetry?.npcDots ?? [];
      if (needsStandingsUpdate) {
        const playerSpec = this.controller.spec;
        const rawDots = this.npcManager.getTelemetryDots();
        npcDots = rawDots.map((d) => ({ ...d }));
        const standings: RaceStandingEntry[] = [
          {
            name: playerSpec.standingsName,
            colorHex: playerSpec.standingsColor,
            isPlayer: true,
            position: 1,
            totalProgress: playerTotalProg,
            bestLapMs: this.bestLapMs ?? undefined,
          },
        ];
        for (let i = 0; i < rawDots.length; i++) {
          const d = rawDots[i];
          // Melhor volta aproximada do NPC: observa a passagem de cada fronteira inteira
          // de totalProgress (volta completa) nos snapshots de ~50 ms.
          const floor = Math.floor(d.totalProgress);
          const prevFloor = this.npcLapFloor.get(d.id);
          if (this.raceStarted && this.raceStartMs > 0) {
            if (!this.npcLapStartMs.has(d.id)) {
              this.npcLapStartMs.set(d.id, this.raceStartMs);
            }
            if (prevFloor !== undefined && floor > prevFloor) {
              const lapStart = this.npcLapStartMs.get(d.id) ?? this.raceStartMs;
              const lapMs = now - lapStart;
              if (lapStart > 0 && lapMs > 5000) {
                const prevBest = this.npcBestLapMs.get(d.id);
                if (prevBest === undefined || lapMs < prevBest) {
                  this.npcBestLapMs.set(d.id, lapMs);
                }
              }
              this.npcLapStartMs.set(d.id, now);
            }
          }
          if (prevFloor === undefined || floor !== prevFloor) {
            this.npcLapFloor.set(d.id, floor);
          }
          standings.push({
            name: d.name,
            colorHex: d.colorHex,
            isPlayer: false,
            position: 1,
            totalProgress: d.totalProgress,
            bestLapMs: this.npcBestLapMs.get(d.id),
            finished: d.totalProgress >= this.totalLaps - 1e-4,
          });
        }
        standings.sort((a, b) => b.totalProgress - a.totalProgress);
        for (let idx = 0; idx < standings.length; idx++) {
          standings[idx].position = idx + 1;
          if (standings[idx].isPlayer) {
            this.lastLivePosition = idx + 1;
            if (idx === 0 && this.finalLapTracking && !this.raceFinished) {
              this.ledFinalLap = true;
            }
          }
        }
        this.cachedStandings = standings;
      }

      const livePos = this.lastLivePosition;
      if (
        this.raceStarted &&
        !this.raceFinished &&
        this.lapStartMs > 0 &&
        now - this.lapStartMs > 2500 &&
        this.audioPrevPosition > 0 &&
        livePos !== this.audioPrevPosition
      ) {
        this.soundEngine.triggerWorldLapEvent(
          livePos < this.audioPrevPosition ? 'positionGain' : 'positionLoss',
        );
      }
      this.audioPrevPosition = livePos;
      if (this.raceFinished && !this.raceFinishRecorded) {
        this.raceFinishRecorded = true;
        this.finalPosition = livePos;
        this.isVictory = livePos === 1;
        this.soundEngine.playLapChime(this.isVictory);
        this.soundEngine.triggerWorldLapEvent('finish');
        this.finalizeFinishTelemetry();
        if (this.isVictory) {
          this.triggerVictoryCelebration();
        }
      }

      telemetry.lap = Math.min(this.totalLaps, this.playerCompletedLaps + 1);
      telemetry.totalLaps = this.totalLaps;
      telemetry.position = this.raceFinished ? this.finalPosition : livePos;
      telemetry.totalRacers = this.cachedStandings.length;
      telemetry.lapTimeMs = this.raceFinished
        ? this.lastCompletedLapMs || this.totalRaceMs
        : this.raceStarted
          ? Math.max(0, now - this.lapStartMs)
          : 0;
      telemetry.bestLapMs = this.bestLapMs;
      telemetry.totalRaceMs = this.raceFinished
        ? this.totalRaceMs
        : this.raceStarted
          ? Math.max(0, now - this.raceStartMs)
          : 0;
      telemetry.racePhase = this.racePhase;
      telemetry.countdownLights = this.litRedLights;
      telemetry.raceStarted = this.raceStarted;
      telemetry.raceFinished = this.raceFinished;
      telemetry.isVictory = this.isVictory;
      telemetry.npcDots = npcDots;
      telemetry.standings = this.cachedStandings;
      telemetry.finishSummary = this.finishSummary;
    } else {
      telemetry.racePhase = this.racePhase;
      telemetry.countdownLights = this.litRedLights;
    }

    this.latestTelemetry = telemetry;

    const absSpeed = Math.abs(this.controller.speed);
    const burnoutSmoke = input.handbrake && absSpeed > 5.0 ? 0.85 : 0;
    const playerSlipRatio = Math.max(this.controller.slipRatio, burnoutSmoke);
    const driftSlipFactor =
      playerSlipRatio > 0.25 ? clamp((playerSlipRatio - 0.25) / 0.65, 0.15, 1) : 0;

    const maxSpeedMs =
      (this.controller.spec.gearMaxSpeeds[this.controller.spec.gearMaxSpeeds.length - 1] ?? 64.5) *
      this.handlingTuning.topSpeedScale;

    const camPos = this.camera.position;
    const camTarget = this.camera.target;
    const fdx = camTarget.x - camPos.x;
    const fdy = camTarget.y - camPos.y;
    const fdz = camTarget.z - camPos.z;
    const fLen = Math.hypot(fdx, fdy, fdz) || 1;
    const safeDtCam = Math.max(0.004, Math.min(0.05, dt));
    let camVx = 0;
    let camVy = 0;
    let camVz = 0;
    if (this.hasPrevListenerCam) {
      camVx = clamp((camPos.x - this.prevListenerCamX) / safeDtCam, -75, 75);
      camVy = clamp((camPos.y - this.prevListenerCamY) / safeDtCam, -35, 35);
      camVz = clamp((camPos.z - this.prevListenerCamZ) / safeDtCam, -75, 75);
    } else {
      this.hasPrevListenerCam = true;
    }
    this.prevListenerCamX = camPos.x;
    this.prevListenerCamY = camPos.y;
    this.prevListenerCamZ = camPos.z;

    this.audioListenerBuf.posX = camPos.x;
    this.audioListenerBuf.posY = camPos.y;
    this.audioListenerBuf.posZ = camPos.z;
    this.audioListenerBuf.fwdX = fdx / fLen;
    this.audioListenerBuf.fwdY = fdy / fLen;
    this.audioListenerBuf.fwdZ = fdz / fLen;
    this.audioListenerBuf.vx = camVx;
    this.audioListenerBuf.vy = camVy;
    this.audioListenerBuf.vz = camVz;

    this.soundEngine.update(
      telemetry.rpm,
      Math.max(input.throttle, input.revBlip ? 1 : 0),
      Math.max(
        this.controller.slipRatio,
        burnoutSmoke,
        this.controller.wheelSlipFront,
        this.controller.wheelSlipRear,
      ),
      this.controller.speed,
      this.controller.surfaceCurb,
      this.controller.surfaceOffRoad,
      dt,
      telemetry.gear,
      this.cameraPreset === 'hood',
      telemetry.latAccel,
      input.handbrake,
      maxSpeedMs,
      this.npcManager?.getAudioSources(),
      this.audioListenerBuf,
      Math.max(this.controller.wallScrape, this.controller.bodyScrape),
      this.controller.pos.x,
      this.controller.pos.z,
      true,
    );
    if (telemetry.impactSpeed > 1.15) {
      this.soundEngine.playImpact(telemetry.impactSpeed, telemetry.impactLateralScrape);
      this.soundEngine.triggerWorldCollision(
        telemetry.impactSpeed,
        telemetry.impactLateralScrape,
        this.controller.pendingCameraImpactSide,
      );
    }
    if (this.controller.pendingCameraImpact > 0) {
      this.camImpactShake = Math.min(
        1.0,
        Math.max(this.camImpactShake, this.controller.pendingCameraImpact),
      );
      if (this.controller.pendingCameraImpactSide !== 0) {
        this.camImpactSide = this.controller.pendingCameraImpactSide;
      }
    }
    const bodyScrapeVal = this.controller.bodyScrape;
    if (bodyScrapeVal > 0.08) {
      this.camImpactShake = Math.max(this.camImpactShake, Math.min(0.28, bodyScrapeVal * 0.16));
    }

    this.bodyScrapeSparkCooldown = Math.max(0, this.bodyScrapeSparkCooldown - dt);
    this.bodyScrapeSmokeCooldown = Math.max(0, this.bodyScrapeSmokeCooldown - dt);
    if (this.collisionSparks) {
      if (this.controller.pendingSpark.active) {
        this.collisionSparks.emit(this.controller.pendingSpark, true, 1.0);
      }
      if (bodyScrapeVal > 0.08 && this.bodyScrapeSparkCooldown <= 0) {
        const sc = this.controller.bodyScrapeContact;
        const scSpd = Math.hypot(sc.vx, sc.vz);
        const invSpd = scSpd > 0.5 ? 1 / scSpd : 0;
        const sp = this.bodyScrapeSparkBuf;
        sp.active = true;
        sp.worldX = sc.x;
        sp.worldY = sc.y;
        sp.worldZ = sc.z;
        // Spray sparks backward & slightly sideways relative to the sliding chassis
        const sideSign = Math.random() < 0.5 ? -1 : 1;
        sp.normalX = -sc.vx * invSpd * 0.7 + sc.vz * invSpd * 0.35 * sideSign;
        sp.normalZ = -sc.vz * invSpd * 0.7 - sc.vx * invSpd * 0.35 * sideSign;
        sp.carVx = sc.vx;
        sp.carVz = sc.vz;
        sp.deltaV = Math.max(this.controller.bodyImpactSpeed, 2.4 + scSpd * 0.42);
        sp.scrapeFactor = clamp(0.45 + bodyScrapeVal * 0.55, 0.45, 1.0);
        this.collisionSparks.emit(sp, true, 0.9);
        this.bodyScrapeSparkCooldown = 0.032;
      }
      if (this.npcManager) {
        const npcSparks = this.npcManager.getPendingSparks();
        if (npcSparks.length > 0) {
          const camPos = this.camera.globalPosition;
          this.camera.getDirectionToRef(Vector3.Forward(), _camForwardSpark);
          for (let i = 0; i < npcSparks.length; i++) {
            const sp = npcSparks[i];
            const dx = sp.worldX - camPos.x;
            const dy = sp.worldY - camPos.y;
            const dz = sp.worldZ - camPos.z;
            const distSq = dx * dx + dy * dy + dz * dz;
            if (distSq > 85 * 85) continue;
            const fwdDot =
              dx * _camForwardSpark.x +
              dy * _camForwardSpark.y +
              dz * _camForwardSpark.z;
            if (fwdDot < -0.25 && distSq > 22 * 22) continue;
            const countScale = distSq > 48 * 48 ? 0.35 : distSq > 26 * 26 ? 0.65 : 1.0;
            this.collisionSparks.emit(sp, false, countScale);
          }
        }
      }
      this.collisionSparks.update(dt, this.camera);
    }

    // Track gear shifts (upshift + downshift) & high-RPM throttle lifts (> 3600 RPM) synced with backfire pops
    const exhaustTipsEmpty = this.controller.spec.exhaustTips.length === 0;
    this.playerBackfireCooldown = Math.max(0, this.playerBackfireCooldown - dt);
    const peakShiftRpm = Math.max(telemetry.rpm, this.prevPlayerRpm);

    let immediateBackfireIntensity = 0;
    if (!exhaustTipsEmpty) {
      const gearUpshifted =
        telemetry.gear > this.prevPlayerGear &&
        telemetry.gear >= 2 &&
        (input.throttle > 0.22 || peakShiftRpm > 2600);
      const gearDownshifted =
        telemetry.gear > 0 &&
        this.prevPlayerGear > 0 &&
        telemetry.gear < this.prevPlayerGear &&
        peakShiftRpm > 2200;
      const highRpmThrottleLift =
        ((this.prevPlayerThrottle > 0.32 && input.throttle <= 0.14) ||
          (this.prevPlayerRevBlip && !input.revBlip)) &&
        peakShiftRpm > 3600 &&
        this.playerBackfireCooldown <= 0;

      if (gearUpshifted) {
        this.playerHeatBurst = 1.0;
        this.soundEngine.playUpshiftBark();
        if (peakShiftRpm > 2600) {
          this.soundEngine.triggerUpshiftBackfire(peakShiftRpm);
          if (!this.audioDesired) {
            immediateBackfireIntensity = Math.max(immediateBackfireIntensity, 0.95);
            this.playerBackfireQueue.push({ fireAtMs: now + 72, intensity: 0.78 });
          }
        }
        this.playerBackfireCooldown = 0.18;
      } else if (gearDownshifted) {
        this.playerHeatBurst = Math.max(this.playerHeatBurst, 0.95);
        this.soundEngine.triggerUpshiftBackfire(peakShiftRpm);
        if (!this.audioDesired) {
          immediateBackfireIntensity = Math.max(immediateBackfireIntensity, 0.90);
          this.playerBackfireQueue.push({ fireAtMs: now + 78, intensity: 0.82 });
        }
        this.playerBackfireCooldown = 0.22;
      } else if (highRpmThrottleLift) {
        const rpmFactor = clamp((peakShiftRpm - 3600) / 2800, 0.55, 1.1);
        this.playerHeatBurst = Math.max(this.playerHeatBurst, 0.95);
        this.soundEngine.triggerUpshiftBackfire(peakShiftRpm);
        if (!this.audioDesired) {
          immediateBackfireIntensity = Math.max(immediateBackfireIntensity, 0.88 * rpmFactor);
          this.playerBackfireQueue.push({ fireAtMs: now + 74, intensity: 0.80 * rpmFactor });
        }
        this.playerBackfireCooldown = 0.22;
      }
    }

    this.prevPlayerGear = telemetry.gear;
    this.prevPlayerRpm = telemetry.rpm;
    this.prevPlayerThrottle = input.throttle;
    this.prevPlayerRevBlip = input.revBlip;
    if (!exhaustTipsEmpty && input.revBlip && telemetry.rpm > 3400) {
      this.playerHeatBurst = Math.max(this.playerHeatBurst, 0.85);
    }

    // Drain fallback visual crackle pops + exact Web Audio-scheduled backfire flashes
    let queuedPopIntensity = 0;
    if (this.playerBackfireQueue.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.playerBackfireQueue.length; i++) {
        const item = this.playerBackfireQueue[i];
        if (item.fireAtMs <= now) {
          if (item.intensity > queuedPopIntensity) queuedPopIntensity = item.intensity;
        } else {
          this.playerBackfireQueue[writeIdx++] = item;
        }
      }
      this.playerBackfireQueue.length = writeIdx;
    }

    const audioBackfireFlash = this.soundEngine.consumeBackfireFlashes(now);
    const backfireFlash = Math.max(
      immediateBackfireIntensity,
      queuedPopIntensity,
      audioBackfireFlash,
    );
    if (backfireFlash > 0) {
      this.lastVisualBackfireMs = now;
      this.playerHeatBurst = Math.max(this.playerHeatBurst, backfireFlash);
    }

    if (this.smokeSystem) {
      const rpmNorm = clamp((telemetry.rpm - 750) / 5750, 0.05, 1.0);
      const throttleEff = Math.max(input.throttle, input.revBlip ? 0.92 : 0);
      let playerSrc = this.exhaustSourcesBuf[0];
      if (!playerSrc || playerSrc.id !== 'player') {
        playerSrc = {
          id: 'player',
          bodyShell: this.controller.rig.bodyShell,
          root: this.controller.rig.root,
          speed: this.controller.speed,
          rpmNorm,
          throttle: throttleEff,
          heatBurst: this.playerHeatBurst,
          isPlayer: true,
          exhaustTipOffsets: this.controller.spec.exhaustTips,
          exhaustPipeDiameter: this.controller.spec.exhaustPipeDiameter,
        };
        this.exhaustSourcesBuf[0] = playerSrc;
      } else {
        playerSrc.bodyShell = this.controller.rig.bodyShell;
        playerSrc.root = this.controller.rig.root;
        playerSrc.speed = this.controller.speed;
        playerSrc.rpmNorm = rpmNorm;
        playerSrc.throttle = throttleEff;
        playerSrc.heatBurst = this.playerHeatBurst;
        playerSrc.exhaustTipOffsets = this.controller.spec.exhaustTips;
        playerSrc.exhaustPipeDiameter = this.controller.spec.exhaustPipeDiameter;
      }

      if (backfireFlash > 0) {
        this.smokeSystem.triggerBackfireFlame(playerSrc, backfireFlash);
      }

      let count = 1;
      if (this.npcManager) {
        const npcSources = this.npcManager.getExhaustSources();
        for (let i = 0; i < npcSources.length; i++) {
          const npcSrc = npcSources[i];
          this.exhaustSourcesBuf[count++] = npcSrc;
          if (npcSrc.heatBurst >= 0.999) {
            this.smokeSystem.triggerBackfireFlame(npcSrc, 0.85);
            this.smokeSystem.emitExhaustPuff(npcSrc, 0.5);
          }
        }
      }
      if (bodyScrapeVal > 0.10 && this.bodyScrapeSmokeCooldown <= 0) {
        const sc = this.controller.bodyScrapeContact;
        this.smokeSystem.emitBodyScrapeSmoke(sc.x, sc.y, sc.z, sc.vx, sc.vz, bodyScrapeVal);
        this.bodyScrapeSmokeCooldown = 0.042;
      }
      if (this.npcManager) {
        const rivalSmoke = this.npcManager.getRapierScrapeSmoke();
        for (let i = 0; i < rivalSmoke.length; i++) {
          const rs = rivalSmoke[i];
          this.smokeSystem.emitBodyScrapeSmoke(rs.x, rs.y, rs.z, rs.vx, rs.vz, rs.intensity);
        }
      }
      this.exhaustSourcesBuf.length = count;
      this.smokeSystem.update(dt, this.camera);
      this.exhaustFlames?.update(dt, this.exhaustSourcesBuf, this.dayNightState.nightFactor);
      const cheerFlash =
        this.victoryCheerTimer > 0 ? Math.max(this.greenFlashTimer, 2.4) : this.greenFlashTimer;
      this.grandstandCrowd?.update(
        dt,
        this.controller.rig.root.position,
        this.controller.speed,
        this.racePhase,
        this.dayNightState.nightFactor,
        cheerFlash,
      );
      this.victoryConfetti?.update(dt);
    }

    if (this.tireSmokeSystem) {
      const ctrl = this.controller;
      if (ctrl) {
        const spec = ctrl.spec;
        let playerTire = this.tireSourcesBuf[0];
        if (!playerTire || playerTire.id !== 'player') {
          playerTire = {
            id: 'player',
            root: ctrl.rig.root,
            isPlayer: true,
            speed: ctrl.speed,
            latVel: ctrl.latVel,
            throttle: input.throttle,
            brake: input.brake,
            handbrake: input.handbrake,
            frontHalfTrack: spec.frontHalfTrack,
            rearHalfTrack: spec.rearHalfTrack,
            frontTireZ: spec.frontTireZ,
            rearTireZ: spec.rearTireZ,
            frontHalfTireW: spec.frontHalfTireW,
            rearHalfTireW: spec.rearHalfTireW,
            frontLatSlip: ctrl.tireFrontLatSlip,
            rearLatSlip: ctrl.tireRearLatSlip,
            frontLongSlip: ctrl.tireFrontLongSlip,
            rearLongSlip: ctrl.tireRearLongSlip,
            frontGripUse: ctrl.tireFrontGripUse,
            rearGripUse: ctrl.tireRearGripUse,
            tireHeatFront: ctrl.tireHeatFront,
            tireHeatRear: ctrl.tireHeatRear,
          };
          this.tireSourcesBuf[0] = playerTire;
        } else {
          playerTire.root = ctrl.rig.root;
          playerTire.speed = ctrl.speed;
          playerTire.latVel = ctrl.latVel;
          playerTire.throttle = input.throttle;
          playerTire.brake = input.brake;
          playerTire.handbrake = input.handbrake;
          playerTire.frontHalfTrack = spec.frontHalfTrack;
          playerTire.rearHalfTrack = spec.rearHalfTrack;
          playerTire.frontTireZ = spec.frontTireZ;
          playerTire.rearTireZ = spec.rearTireZ;
          playerTire.frontHalfTireW = spec.frontHalfTireW;
          playerTire.rearHalfTireW = spec.rearHalfTireW;
          playerTire.frontLatSlip = ctrl.tireFrontLatSlip;
          playerTire.rearLatSlip = ctrl.tireRearLatSlip;
          playerTire.frontLongSlip = ctrl.tireFrontLongSlip;
          playerTire.rearLongSlip = ctrl.tireRearLongSlip;
          playerTire.frontGripUse = ctrl.tireFrontGripUse;
          playerTire.rearGripUse = ctrl.tireRearGripUse;
          playerTire.tireHeatFront = ctrl.tireHeatFront;
          playerTire.tireHeatRear = ctrl.tireHeatRear;
        }
        let tireCount = 1;
        if (this.npcManager) {
          const npcTires = this.npcManager.getTireSmokeSources();
          for (let i = 0; i < npcTires.length; i++) {
            this.tireSourcesBuf[tireCount++] = npcTires[i];
          }
        }
        this.tireSourcesBuf.length = tireCount;
        this.tireSmokeSystem.update(dt, this.camera, this.tireSourcesBuf);
      } else {
        this.tireSmokeSystem.update(dt, this.camera, this.tireSourcesBuf);
      }
    }

    if (this.streetLampLights) {
      if (this.npcManager) {
        const npcCount = this.npcManager.getCarMeshCount();
        if (npcCount !== this.lastNpcLampMeshCount) {
          this.lastNpcLampMeshCount = npcCount;
          this.streetLampLights.registerCarMeshes('npcs', this.npcManager.getCarMeshes());
        }
      }
      this.streetLampLights.update(
        this.dayNightState.nightFactor,
        this.camera,
        this.controller.rig.root.position,
        dt,
      );
    }

    if (this.skidMarkSystem) {
      const frontTireOffsets = this.getFrontTireOffsetsBuf();
      const frontTireSlip = this.controller.wheelSlipFront;
      const rearTireSlip = this.controller.wheelSlipRear;
      let playerSkid = this.skidSourcesBuf[0];
      if (!playerSkid || playerSkid.id !== 'player') {
        playerSkid = {
          id: 'player',
          root: this.controller.rig.root,
          speed: this.controller.speed,
          slipRatio: playerSlipRatio,
          brake: input.brake,
          handbrake: input.handbrake,
          isPlayer: true,
          tireWidth: this.controller.spec.rearHalfTireW * 2,
          rearTireOffsets: this.controller.spec.rearTireSmokeOffsets,
          frontSlip: frontTireSlip,
          rearSlip: rearTireSlip,
          frontTireOffsets,
          frontTireWidth: this.controller.spec.frontHalfTireW * 2,
        };
        this.skidSourcesBuf[0] = playerSkid;
      } else {
        playerSkid.root = this.controller.rig.root;
        playerSkid.speed = this.controller.speed;
        playerSkid.slipRatio = playerSlipRatio;
        playerSkid.brake = input.brake;
        playerSkid.handbrake = input.handbrake;
        playerSkid.tireWidth = this.controller.spec.rearHalfTireW * 2;
        playerSkid.rearTireOffsets = this.controller.spec.rearTireSmokeOffsets;
        playerSkid.frontSlip = frontTireSlip;
        playerSkid.rearSlip = rearTireSlip;
        playerSkid.frontTireOffsets = frontTireOffsets;
        playerSkid.frontTireWidth = this.controller.spec.frontHalfTireW * 2;
      }

      let skidCount = 1;
      if (this.npcManager) {
        const npcSkids = this.npcManager.getSkidSources();
        for (let i = 0; i < npcSkids.length; i++) {
          this.skidSourcesBuf[skidCount++] = npcSkids[i];
        }
      }
      this.skidSourcesBuf.length = skidCount;
      this.skidMarkSystem.update(dt, this.camera, this.skidSourcesBuf);
    }
    if (
      this.racePhase === 'racing' &&
      this.controller?.spec.exhaustTips.length !== 0 &&
      telemetry.rpm >= 6280 &&
      Math.max(input.throttle, input.revBlip ? 1 : 0) > 0.72
    ) {
      this.playerHeatBurst = Math.max(this.playerHeatBurst, 0.72);
    }
    this.playerHeatBurst = Math.max(0, this.playerHeatBurst - dt * 3.8);

    // Animate sunset sky clouds & dual-layer water shimmer
    this.elapsedSec += dt;
    this.updateDesertScenery?.(dt, this.elapsedSec);
    if (this.skyMat) {
      this.skyMat.setFloat('uTime', this.elapsedSec);
    }
    if (this.hazeMats.length > 0) {
      const camPos = this.camera.globalPosition;
      for (let i = 0; i < this.hazeMats.length; i++) {
        this.hazeMats[i].setFloat('uTime', this.elapsedSec);
        this.hazeMats[i].setVector3('uCamPos', camPos);
      }
    }
    if (this.waterTex) {
      this.waterTex.uOffset = (this.waterTex.uOffset + dt * 0.03) % 1;
      this.waterTex.vOffset = (this.waterTex.vOffset + dt * 0.015) % 1;
    }
    if (this.waterBumpTex) {
      this.waterBumpTex.uOffset = (this.waterBumpTex.uOffset - dt * 0.022) % 1;
      this.waterBumpTex.vOffset = (this.waterBumpTex.vOffset + dt * 0.018) % 1;
    }

    // Grounded blobShadow offset follows player car; sunLight position snaps in shadow-texel increments
    const { pos } = this.controller;
    const rolloverActive = this.controller.isVehicleRolloverActive();
    const roadGroundY = driveSurfaceHeightAtToRef(pos.x, pos.z, _groundSample).y;
    if (this.contactShadow) {
      this.contactShadow.isVisible = true;
      const sinY = Math.sin(this.controller.yaw);
      const cosY = Math.cos(this.controller.yaw);
      const zOff = rolloverActive ? 0 : this.contactShadowOffsetZ;
      this.contactShadow.position.set(
        pos.x + sinY * zOff,
        roadGroundY + 0.024,
        pos.z + cosY * zOff,
      );
      if (this.contactShadow.rotationQuaternion) {
        Quaternion.RotationYawPitchRollToRef(
          this.controller.yaw,
          this.controller.slopePitchRad,
          this.controller.slopeRollRad,
          this.contactShadow.rotationQuaternion,
        );
      }
      const [cw, ch] = this.controller.spec.contactShadowSize;
      const lift = Math.max(0, this.controller.getBodyHeightAboveGround() - 0.85);
      const airScale = rolloverActive ? 1.0 + Math.min(0.45, lift * 0.22) : 1.0;
      this.contactShadow.scaling.set((cw / 2.78) * airScale, 1, (ch / 5.6) * airScale);
    }
    if (this.tireContactShadows.length === 4) {
      // Hide tire shadows when car is flipped/rolling/airborne so they never float glued to upside-down wheels.
      const wheelGrounds = this.controller.getWheelGroundHeights();
      const rootY = this.controller.rig.root.position.y;
      const slopePitch = this.controller.slopePitchRad;
      const slopeRoll = this.controller.slopeRollRad;
      for (let i = 0; i < 4; i++) {
        const patch = this.tireContactShadows[i];
        if (!patch.parent) continue;
        if (rolloverActive) {
          patch.isVisible = false;
          continue;
        }
        patch.isVisible = true;
        const planeY = rootY - slopePitch * patch.position.z + slopeRoll * patch.position.x;
        patch.position.y = clamp(wheelGrounds[i] - planeY, -0.35, 0.35) + 0.012;
      }
    }
    if (!this.shadowGenerator?.getShadowMap()) {
      this.keyLight.position.set(
        pos.x + this.lightOffset.x,
        pos.y + this.lightOffset.y,
        pos.z + this.lightOffset.z,
      );
    }
    this.worldProximityCull?.(pos.x, pos.z);

    this.updateCamera(dt, telemetry);
    this.skyAtmosphere?.updateCelestialPositions(this.dayNightState, this.camera.position);

    this.wheelMotionBlur.update(dt, this.controller, input);

    if (this.speedLinesSystem) {
      const rw = this.engine.getRenderWidth();
      const rh = Math.max(1, this.engine.getRenderHeight());
      const aspect = rw / rh;
      const devSpeedOverride =
        import.meta.env.DEV && typeof window !== 'undefined'
          ? (window as unknown as { __rushDebugSpeedKmh?: number }).__rushDebugSpeedKmh
          : undefined;
      const showWindLines =
        ((this.cameraPreset === 'chase' || this.cameraPreset === 'hood') &&
          this.racePhase === 'racing') ||
        (import.meta.env.DEV && typeof devSpeedOverride === 'number');
      // DEV-only override so the speed FX can be inspected at fixed speeds without driving
      // (window.__rushDebugSpeedKmh = 200). No effect in prod.
      const debugSpeed =
        import.meta.env.DEV && typeof window !== 'undefined'
          ? (window as unknown as { __rushDebugSpeedKmh?: number }).__rushDebugSpeedKmh
          : undefined;
      const fxSpeedKmh =
        typeof debugSpeed === 'number' && Number.isFinite(debugSpeed)
          ? debugSpeed
          : Math.abs(this.controller.speed) * 3.6;
      this.speedLinesSystem.update(
        dt,
        this.camera,
        aspect,
        fxSpeedKmh,
        showWindLines,
        this.dayNightState.nightFactor,
      );
      this.speedRushSystem?.update(dt, this.camera, aspect, fxSpeedKmh, showWindLines);
      this.volumetricLightSystem?.update(
        dt,
        aspect,
        this.dayNightState,
        !this.isSoftwareGl && this.cameraPreset !== 'overview',
        this.scene.fogColor,
        this.scene.fogDensity,
      );
      this.speedBlurSystem?.update(
        dt,
        aspect,
        fxSpeedKmh,
        showWindLines,
        this.cameraPreset === 'hood',
      );
      this.dragDebrisSystem?.update(
        dt,
        this.camera,
        fxSpeedKmh,
        showWindLines,
        this.controller.surfaceOffRoad > 0.25,
      );
    }

    if (willEmitTelemetry) {
      this.lastTelemetryEmit = now;
      this.lastEmittedPhase = telemetry.racePhase;
      this.lastEmittedLights = telemetry.countdownLights;
      this.lastEmittedSteerSign = steerSign;
      this.lastEmittedThrottleActive = throttleAct;
      this.lastEmittedBrakeActive = brakeAct;
      this.lastEmittedCanRight = Boolean(telemetry.canRightCar);
      this.callbacks.onTelemetry({
        ...telemetry,
        suspTravelMm: [
          telemetry.suspTravelMm[0],
          telemetry.suspTravelMm[1],
          telemetry.suspTravelMm[2],
          telemetry.suspTravelMm[3],
        ],
      });
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDown);
    this.canvas.addEventListener('pointermove', this.onCanvasPointerMove);
    this.canvas.addEventListener('pointerup', this.onCanvasPointerUp);
    this.canvas.addEventListener('pointercancel', this.onCanvasPointerUp);
    this.canvas.addEventListener('dblclick', this.onCanvasDoubleClick);
    this.canvas.addEventListener('wheel', this.onCanvasWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onCanvasContextMenu);
  }

  private updateCanvasCursor() {
    if (this.chaseOrbitPointerId !== null) {
      this.canvas.style.cursor = 'grabbing';
    } else if (this.cameraPreset === 'hood' || this.paused) {
      this.canvas.style.cursor = 'default';
    } else {
      this.canvas.style.cursor = 'grab';
    }
  }

  private releaseChaseOrbitPointer() {
    if (this.chaseOrbitPointerId !== null) {
      try {
        if (this.canvas.hasPointerCapture?.(this.chaseOrbitPointerId)) {
          this.canvas.releasePointerCapture(this.chaseOrbitPointerId);
        }
      } catch {
        // Ignore pointer capture errors
      }
      this.chaseOrbitPointerId = null;
    }
    this.updateCanvasCursor();
  }

  private resetChaseOrbit(immediate = false) {
    this.chaseOrbitYaw = 0;
    this.chaseOrbitPitch = 0;
    this.chaseOrbitZoom = 0;
    if (immediate) {
      this.chaseOrbitYawSmooth = 0;
      this.chaseOrbitPitchSmooth = 0;
      this.chaseOrbitZoomSmooth = 0;
    }
    this.releaseChaseOrbitPointer();
  }

  private onCanvasPointerDown = (e: PointerEvent) => {
    if (this.disposed || this.paused || this.cameraPreset !== 'chase') {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) {
      return;
    }
    if (this.chaseOrbitPointerId !== null) return;
    this.chaseOrbitPointerId = e.pointerId;
    this.chaseOrbitLastX = e.clientX;
    this.chaseOrbitLastY = e.clientY;
    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
    this.updateCanvasCursor();
  };

  private onCanvasPointerMove = (e: PointerEvent) => {
    if (this.chaseOrbitPointerId !== e.pointerId) return;
    if (this.disposed || this.paused || this.cameraPreset !== 'chase') {
      this.releaseChaseOrbitPointer();
      return;
    }
    const dx = e.clientX - this.chaseOrbitLastX;
    const dy = e.clientY - this.chaseOrbitLastY;
    this.chaseOrbitLastX = e.clientX;
    this.chaseOrbitLastY = e.clientY;
    const nextYaw = this.chaseOrbitYaw + dx * 0.0062;
    this.chaseOrbitYaw = Math.atan2(Math.sin(nextYaw), Math.cos(nextYaw));
    this.chaseOrbitPitch = clamp(this.chaseOrbitPitch + dy * 0.0045, -0.18, 0.85);
  };

  private onCanvasPointerUp = (e: PointerEvent) => {
    if (e.pointerId === this.chaseOrbitPointerId) {
      this.releaseChaseOrbitPointer();
    }
  };

  private onCanvasDoubleClick = () => {
    if (this.cameraPreset === 'chase' && !this.paused) {
      this.resetChaseOrbit(false);
    }
  };

  private onCanvasWheel = (e: WheelEvent) => {
    if (this.cameraPreset !== 'chase' || this.paused || e.deltaY === 0) {
      return;
    }
    e.preventDefault();
    this.chaseOrbitZoom = clamp(this.chaseOrbitZoom + Math.sign(e.deltaY) * 0.45, -1.5, 4.5);
  };

  private onCanvasContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private onContextRestored = () => {
    this.drsWarmupSec = Math.max(this.drsWarmupSec, 0.8);
    this.callbacks.onContextLost(false);
  };

  private onResize = () => {
    if (this.disposed) return;
    this.engine.setHardwareScalingLevel(this.getBaseHardwareScalingLevel() / this.drsRatio);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (
      (e.target instanceof HTMLInputElement && e.target.type !== 'range') ||
      e.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    if (e.code === 'KeyE' || e.code === 'KeyQ') return;
    if (!e.repeat) {
      if (this.flags.transmissionMode === 'manual') {
        if (e.code === 'KeyF') {
          this.shiftUp();
        } else if (e.code === 'KeyZ') {
          this.shiftDown();
        }
      }
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
    this.virtualInput = {};
    this.releaseChaseOrbitPointer();
  };

  private mountPlayerCar(carId: CarModelId, container: AssetContainer): CarMechanicsController {
    const prefix = `player_${carId}_`;
    const playerEntries = container.instantiateModelsToScene(
      (name) => `${prefix}${name}`,
      true,
      { doNotInstantiate: true },
    );
    const playerRoot =
      (playerEntries.rootNodes[0] as TransformNode) ?? new TransformNode(`${prefix}root`, this.scene);
    return this.mountPlayerCarRoot(carId, playerRoot, prefix);
  }

  private mountPlayerCarRoot(
    carId: CarModelId,
    playerRoot: TransformNode,
    prefix: string,
  ): CarMechanicsController {
    const spec = CAR_SPECS[carId];
    const rig = extractCarRig(playerRoot, prefix);
    const ctrl = new CarMechanicsController(rig, this.scene, this.isSoftwareGl, spec);
    // Let the player car materials accept all active lights including the pooled street-lamp lights
    const playerChildMeshes = playerRoot.getChildMeshes(false);
    for (const mesh of playerChildMeshes) {
      const mat = mesh.material as unknown as { maxSimultaneousLights?: number } | null;
      if (mat && typeof mat.maxSimultaneousLights === 'number') {
        mat.maxSimultaneousLights = Math.max(mat.maxSimultaneousLights, 12);
      }
    }
    this.streetLampLights?.registerCarMeshes('player', playerChildMeshes);
    ctrl.setHandlingTuning(this.handlingTuning);
    ctrl.setEngineNativeParams(this.engineNativeParams);
    this.controller = ctrl;
    this.selectedCarId = carId;
    this.soundEngine.setVehicleProfile(
      carId === 'phoenix' ||
      carId === 'hotrod' ||
      carId === 'hotrod33' ||
      carId === 'palomino' ||
      carId === 'palomino_ps2' ||
      carId === 'duntov' ||
      carId === 'shvantraveller' ||
      carId === 'shvancustom' ||
      carId === 'shvan92' ||
      carId === 'conquer' ||
      carId === 'fairheavensw80' ||
      carId === 'fairheavensw84' ||
      carId === 'fairheavenlt' ||
      carId === 'doutrive' ||
      carId === 'negotiator' ||
      carId === 'apx' ||
      carId === 'trinity' ||
      carId === 'canyon'
        ? 'muscle'
        : carId === 'asti' || carId === 'thunderbolt'
          ? 'rally'
          : carId === 'jdm' ||
              carId === 'stinger' ||
              carId === 'goblin' ||
              carId === 'goblin_ps2' ||
              carId === 'libeccio' ||
              carId === 'exterminator' ||
              carId === 'carter'
            ? 'flat6'
            : carId === 'lasley' ||
                carId === 'sanremo' ||
                carId === 'sialia' ||
                carId === 'kiri' ||
                carId === 'lightbody' ||
                carId === 'bokaroo' ||
                carId === 'eugene'
              ? 'compacto'
              : carId === 'milano'
                ? 'hatch'
                : carId,
    );

    if (
      carId !== 'rally' &&
      carId !== 'phoenix' &&
      carId !== 'asti' &&
      carId !== 'jdm' &&
      carId !== 'stinger' &&
      carId !== 'lasley' &&
      carId !== 'hotrod' &&
      carId !== 'hotrod33' &&
      carId !== 'thunderbolt' &&
      carId !== 'sialia' &&
      carId !== 'sanremo' &&
      carId !== 'goblin' &&
      carId !== 'goblin_ps2' &&
      carId !== 'palomino' &&
      carId !== 'palomino_ps2' &&
      carId !== 'duntov' &&
      carId !== 'milano' &&
      carId !== 'kiri' &&
      carId !== 'libeccio' &&
      carId !== 'exterminator' &&
      carId !== 'lightbody' &&
      carId !== 'bokaroo' &&
      carId !== 'shvantraveller' &&
      carId !== 'eugene' &&
      carId !== 'shvancustom' &&
      carId !== 'shvan92' &&
      carId !== 'conquer' &&
      carId !== 'fairheavensw80' &&
      carId !== 'fairheavensw84' &&
      carId !== 'fairheavenlt' &&
      carId !== 'doutrive' &&
      carId !== 'negotiator' &&
      carId !== 'apx' &&
      carId !== 'trinity' &&
      carId !== 'carter' &&
      carId !== 'canyon'
    ) {
      aplicarEstiloLowPoly(playerRoot.getChildMeshes(false), {
        isCarro: true,
        gerarSombra: false,
        receberSombra: false,
        shadowGenerator: null,
        preserveEmissive: true,
      });
    }

    if (carId === 'buggy') {
      const BUGGY_BRIGHTNESS_BOOST = 1.15;
      const seenMats = new Set<PBRMaterial>();
      for (const mesh of playerRoot.getChildMeshes(false)) {
        const mat = mesh.material;
        if (!(mat instanceof PBRMaterial) || seenMats.has(mat)) continue;
        seenMats.add(mat);
        const matName = (mat.name || '').toLowerCase();
        if (matName.includes('glass') || matName.includes('windshield')) continue;
        mat.environmentIntensity *= BUGGY_BRIGHTNESS_BOOST;
        mat.directIntensity *= BUGGY_BRIGHTNESS_BOOST;
        mat.specularIntensity *= BUGGY_BRIGHTNESS_BOOST;
      }
    }

    // Cor de pintura escolhida pelo jogador (persistida por carro); nunca afeta NPCs,
    // pois os materiais do carro do jogador são clones próprios.
    applyCarPaintColor(rig.root, this.carPaintByCar.get(carId) ?? null);

    for (const mesh of playerRoot.getChildMeshes(false)) {
      const mLower = mesh.name.toLowerCase();
      if (
        mLower.includes('headlightbeam') ||
        mLower.includes('headlightcone') ||
        mLower.includes('headlightflare')
      ) {
        continue;
      }
      if (typeof mesh.disableEdgesRendering === 'function') {
        mesh.disableEdgesRendering();
      }
      if (mesh instanceof Mesh) {
        try {
          mesh.convertToFlatShadedMesh();
        } catch {
          // ignore
        }
      }
      if (mesh.material && 'wireframe' in mesh.material) {
        (mesh.material as { wireframe: boolean }).wireframe = false;
      }
    }

    this.playerCastMeshes = [];
    this.playerGlowExcludedMeshes = [];
    for (const mesh of playerRoot.getChildMeshes(false)) {
      const mLower = mesh.name.toLowerCase();
      if (
        mLower.includes('headlightbeam') ||
        mLower.includes('headlightcone') ||
        mLower.includes('headlightflare')
      ) {
        continue;
      }
      if (this.shadowGenerator && isCarShadowCasterMesh(mesh, prefix)) {
        this.shadowGenerator.addShadowCaster(mesh, false);
        this.playerCastMeshes.push(mesh);
      }
      if (this.glowLayer && shouldExcludeFromGlowLayer(mesh)) {
        this.glowLayer.addExcludedMesh(mesh);
        this.playerGlowExcludedMeshes.push(mesh);
      }
    }
    ctrl.setNightFactor(this.dayNightState.nightFactor);

    if (this.contactShadow) {
      const [cw, ch] = spec.contactShadowSize;
      this.contactShadowOffsetZ =
        carId === 'hatch'
          ? 0.065
          : carId === 'flat6'
            ? -0.09
            : carId === 'rally'
              ? 0.0
              : 0;
      // Keep contact shadow in world space so it always stays flat on the asphalt even when the car flips upside down
      this.contactShadow.parent = null;
      this.contactShadow.position.set(
        playerRoot.position.x,
        playerRoot.position.y + 0.024,
        playerRoot.position.z + this.contactShadowOffsetZ,
      );
      if (this.contactShadow.rotationQuaternion) {
        this.contactShadow.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
      }
      this.contactShadow.scaling.set(cw / 2.78, 1, ch / 5.6);
    }
    if (this.tireContactShadows.length === 4) {
      const wheelDefs: ReadonlyArray<readonly [number, number, number, number]> = [
        [spec.frontHalfTrack, spec.frontTireZ, spec.frontRadius, spec.frontHalfTireW],
        [-spec.frontHalfTrack, spec.frontTireZ, spec.frontRadius, spec.frontHalfTireW],
        [spec.rearHalfTrack, spec.rearTireZ, spec.rearRadius, spec.rearHalfTireW],
        [-spec.rearHalfTrack, spec.rearTireZ, spec.rearRadius, spec.rearHalfTireW],
      ];
      for (let i = 0; i < 4; i++) {
        const [lx, lz, radius, halfTireW] = wheelDefs[i];
        const patch = this.tireContactShadows[i];
        patch.parent = playerRoot;
        patch.position.set(lx, 0.012, lz);
        if (patch.rotationQuaternion) {
          patch.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
        }
        patch.scaling.set(halfTireW * 2 * 1.9 + 0.06, 1, radius * 2 * 1.15 + 0.06);
        patch.isVisible = true;
      }
    }

    this.wheelMotionBlur.attach(ctrl, prefix);
    return ctrl;
  }

  public setCarPaintColor(carId: CarModelId, hex: string | null): void {
    const normalized =
      typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
    if (normalized) {
      this.carPaintByCar.set(carId, normalized);
    } else {
      this.carPaintByCar.delete(carId);
    }
    if (this.disposed || this.selectedCarId !== carId) return;
    const root = this.controller?.rig.root;
    if (!root) return;
    // Preserva o estado de freeze: materiais *_bodymat congelados voltam a ser congelados
    // depois da troca de cor; materiais dinâmicos (nomes com 'paint') seguem descongelados.
    const wasFrozen = new Map<PBRMaterial, boolean>();
    for (const mesh of root.getChildMeshes(false)) {
      const mat = mesh.material;
      if (mat instanceof PBRMaterial && !wasFrozen.has(mat)) {
        wasFrozen.set(mat, mat.isFrozen);
      }
    }
    const touched = applyCarPaintColor(root, normalized);
    for (const mat of touched) {
      if (wasFrozen.get(mat)) mat.freeze();
    }
  }

  public async setPlayerCar(carId: CarModelId): Promise<void> {
    if (this.disposed) return;
    if (this.racePhase !== 'ready' || this.raceFinished) {
      this.resetCar();
    }
    this.pendingCarId = carId;
    if (this.selectedCarId === carId) return;

    const spec = CAR_SPECS[carId];
    let container = this.carContainers.get(carId);
    if (!container && spec.glbPath) {
      container = await loadGlbAssetContainer(spec.glbPath, this.scene);
      if (this.disposed) {
        container.dispose();
        return;
      }
      this.carContainers.set(carId, container);
    }

    if (
      this.disposed ||
      this.racePhase !== 'ready' ||
      this.pendingCarId !== carId ||
      this.selectedCarId === carId
    ) {
      return;
    }

    if (this.shadowGenerator) {
      for (const mesh of this.playerCastMeshes) {
        this.shadowGenerator.removeShadowCaster(mesh, false);
      }
    }
    this.playerCastMeshes = [];
    if (this.glowLayer) {
      for (const mesh of this.playerGlowExcludedMeshes) {
        this.glowLayer.removeExcludedMesh(mesh);
      }
    }
    this.playerGlowExcludedMeshes = [];
    this.wheelMotionBlur.clearDiscs();
    if (this.contactShadow) {
      this.contactShadow.parent = null;
    }
    for (let i = 0; i < this.tireContactShadows.length; i++) {
      this.tireContactShadows[i].parent = null;
      this.tireContactShadows[i].isVisible = false;
    }
    this.controller?.dispose();
    this.controller = null;

    const prefix = `player_${carId}_`;
    const nextCtrl = container
      ? this.mountPlayerCar(carId, container)
      : this.mountPlayerCarRoot(
          carId,
          carId === 'flat6'
            ? createProceduralFlat6Root(this.scene, prefix)
            : createProceduralBuggyRoot(this.scene, prefix),
          prefix,
        );
    syncGlowLayerMeshes(this.glowLayer, this.scene);
    this.applyAlphaQualitySettings();
    normalizeSceneMaterials(this.scene);
    if (!this.disposed) {
      await precompileSubtreeShaders(nextCtrl.rig.root);
      freezeCarMaterials(this.scene);
    }
    if (this.disposed) return;
    nextCtrl.resetPosition();
    this.smokeSystem?.reset();
    this.tireSmokeSystem?.reset();
    this.exhaustFlames?.reset();
    this.collisionSparks?.reset();
    this.skidMarkSystem?.reset();
    this.prevPlayerGear = 1;
    this.prevPlayerRpm = 840;
    this.prevPlayerThrottle = 0;
    this.prevPlayerRevBlip = false;
    this.playerBackfireCooldown = 0;
    this.playerBackfireQueue.length = 0;
    this.playerHeatBurst = 0;
    this.prevPlayerX = 0;
    this.prevPlayerZ = 0;
    const startProg = getTrackProgressFromXZ(0, 0);
    this.playerWpIdx = startProg.wpIdx;
    this.playerPrevProgress = startProg.progress;
    this.camFollowYaw = 0;
    this.camStableYaw = 0;
    this.camRolloverBlend = 0;
    this.bodyScrapeSparkCooldown = 0;
    this.bodyScrapeSmokeCooldown = 0;
    this.cameraYawLag = 0;
    this.camLatOffset = 0;
    this.camAccelOffset = 0;
    this.camTrackVibPhase = 0;
    this.camRoadVibPhase = 0;
    this.camera.rotation.z = 0;
    this.hasPrevCamCarPos = false;
    this.resetChaseOrbit(true);
    this.cameraTransitionActive = true;
  }

  public setFlags(next: Partial<CarControlFlags>) {
    this.flags = { ...this.flags, ...next };
  }

  public setHandlingTuning(next: Partial<CarHandlingTuning>) {
    this.handlingTuning = normalizeHandlingTuning({ ...this.handlingTuning, ...next });
    this.controller?.setHandlingTuning(this.handlingTuning);
  }

  public getHandlingTuning(): CarHandlingTuning {
    return { ...this.handlingTuning };
  }

  public setEngineNativeParams(next: Partial<EngineNativeParams>) {
    this.engineNativeParams = normalizeEngineNativeParams({
      ...this.engineNativeParams,
      ...next,
    });
    this.controller?.setEngineNativeParams(this.engineNativeParams);
  }

  public getEngineNativeParams(): EngineNativeParams {
    return { ...this.engineNativeParams };
  }

  public setNpcTuning(next: Partial<NpcTuningConfig>) {
    this.npcTuning = normalizeNpcTuning({
      ...this.npcTuning,
      ...next,
      perNpc: next.perNpc
        ? { ...this.npcTuning.perNpc, ...next.perNpc }
        : this.npcTuning.perNpc,
    });
    this.npcManager?.setNpcTuning(this.npcTuning);
  }

  public getNpcTuning(): NpcTuningConfig {
    return normalizeNpcTuning(this.npcTuning);
  }

  public respawnNpcs() {
    this.npcManager?.respawnNpcs();
  }

  public shiftUp() {
    this.controller?.shiftUp();
    this.soundEngine.playGearClick();
  }

  public shiftDown() {
    this.controller?.shiftDown();
    this.soundEngine.playGearClick();
  }

  public playHorn(durationMs = 380) {
    this.soundEngine.playHorn(durationMs);
  }

  public playTurnBlinker() {
    this.soundEngine.playTurnBlinker();
  }

  public setVirtualInput(next: Partial<CarInputState>) {
    this.virtualInput = { ...this.virtualInput, ...next };
  }

  private computeOverviewPose(): { target: Vector3; pos: Vector3; fov: number } {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < TRACK_WAYPOINTS.length; i++) {
      const p = TRACK_WAYPOINTS[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    if (!Number.isFinite(minX)) {
      minX = -400;
      maxX = 600;
      minZ = -450;
      maxZ = 550;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    // Frame the full track plus surrounding mountain foothills inside the viewport.
    const spanX = Math.max(400, (maxX - minX) * 1.45);
    const spanZ = Math.max(400, (maxZ - minZ) * 1.45);
    const fov = 48 * DEG2RAD;
    const aspect = Math.max(
      0.45,
      this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight()),
    );
    const tanHalfV = Math.tan(fov * 0.5);
    const tanHalfH = tanHalfV * aspect;
    const height = Math.max(
      (spanZ * 0.5) / tanHalfV,
      (spanX * 0.5) / tanHalfH,
      900,
    );
    return {
      target: new Vector3(cx, 0, cz),
      pos: new Vector3(cx, height, cz - height * 0.03),
      fov,
    };
  }

  public setCameraPreset(preset: CameraPreset) {
    this.cameraPreset = preset;
    this.resetChaseOrbit(true);

    const cloudsMesh = this.scene.getMeshByName('lowPolySunsetClouds');
    if (preset === 'overview') {
      this.camera.minZ = 1.0;
      this.camera.maxZ = 7500;
      this.camera.lowerRadiusLimit = 80;
      this.camera.upperRadiusLimit = 4500;
      this.camera.lowerBetaLimit = 0.02;
      this.camera.upperBetaLimit = Math.PI * 0.46;
      this.camera.panningSensibility = 1.5;
      this.camera.wheelPrecision = 0.35;
      this.scene.fogMode = Scene.FOGMODE_NONE;
      this.scene.fogDensity = 0;
      if (cloudsMesh) cloudsMesh.isVisible = false;
      const pose = this.computeOverviewPose();
      this.camera.fov = pose.fov;
      this.camera.setTarget(pose.target, false, true);
      this.camera.setPosition(pose.pos);
      this.camera.rotation.z = 0;
      this.cameraTransitionActive = false;
    } else {
      this.camera.minZ = 0.15;
      this.camera.maxZ = 3400;
      this.camera.lowerRadiusLimit = 2.0;
      this.camera.upperRadiusLimit = 65.0;
      this.camera.lowerBetaLimit = 0.15;
      this.camera.upperBetaLimit = Math.PI * 0.58;
      this.camera.panningSensibility = 0;
      this.camera.wheelPrecision = 20;
      this.scene.fogMode = Scene.FOGMODE_NONE;
      this.scene.fogDensity = 0;
      if (cloudsMesh) cloudsMesh.isVisible = true;
      this.cameraTransitionActive = true;
    }
    this.syncAtmosphericEffects();

    if (preset === 'studio' || preset === 'suspension' || preset === 'overview') {
      if (!this.cameraControlAttached) {
        this.camera.attachControl(this.canvas, true);
        this.cameraControlAttached = true;
      }
    } else if (this.cameraControlAttached) {
      this.camera.detachControl();
      this.cameraControlAttached = false;
    }
    if (preset === 'chase' && this.controller) {
      this.camFollowYaw = this.controller.yaw;
      this.cameraYawLag = 0;
      this.camLatOffset = 0;
    }
    this.updateCanvasCursor();
    this.soundEngine.setCameraPerspective(preset === 'hood');
  }

  public getTimeOfDay(): number {
    return this.targetTimeOfDay;
  }

  public setGraphicsQuality(id: GraphicsQualityId): void {
    this.graphicsQualityId = id;
    this.graphicsPreset = resolveGraphicsPreset(id, {
      softwareGl: this.isSoftwareGl,
      mobile: this.isMobile,
      cores: this.hardwareCores,
    });
    this.applyGraphicsQuality();
  }

  public getGraphicsQuality(): GraphicsQualityId {
    return this.graphicsQualityId;
  }

  public getResolvedGraphicsQuality(): ResolvedGraphicsQuality {
    return this.graphicsPreset.id;
  }

  public getRenderStats(): RenderStats {
    const shadowMap = this.shadowGenerator?.getShadowMap();
    return {
      fps: Math.round(this.engine.getFps()),
      quality: this.graphicsQualityId,
      resolvedQuality: this.graphicsPreset.id,
      drsRatio: this.drsRatio,
      hardwareScaling: this.engine.getHardwareScalingLevel(),
      renderWidth: this.engine.getRenderWidth(),
      renderHeight: this.engine.getRenderHeight(),
      totalMeshes: this.scene.meshes.length,
      activeMeshes: this.scene.getActiveMeshes().length,
      shadowsEnabled: Boolean(
        this.shadowGenerator && this.keyLight?.shadowEnabled && this.shadowsRenderingActive,
      ),
      shadowRefreshRate: shadowMap ? Number(shadowMap.refreshRate) : 0,
      shadowMapSize: this.shadowMapSize,
      glowEnabled: Boolean(this.glowLayer?.isEnabled),
      bloomEnabled: Boolean(
        this.pipeline?.bloomEnabled && !this.drsBloomDisabled && this.pipeline.bloomWeight > 0,
      ),
    };
  }

  /** Teleports the player back onto the nearest track centerline, keeping race progress. */
  public recoverToTrack(): boolean {
    if (!this.controller || this.disposed) return false;
    if (this.racePhase !== 'racing' || this.raceFinished) return false;
    const pos = this.controller.pos;
    const wpIdx = findNearestWaypointIdx(pos.x, pos.z);
    const wp = TRACK_WAYPOINTS[wpIdx];
    if (!wp) return false;
    const yaw = Math.atan2(wp.tanX, wp.tanZ);
    this.controller.resetPosition(wp.x, wp.z, yaw);
    this.hasPrevCamCarPos = false;
    this.camFollowYaw = yaw;
    this.camStableYaw = yaw;
    this.camRolloverBlend = 0;
    this.bodyScrapeSparkCooldown = 0;
    this.bodyScrapeSmokeCooldown = 0;
    this.cameraYawLag = 0;
    this.camLatOffset = 0;
    this.camAccelOffset = 0;
    this.camTrackVibPhase = 0;
    this.camRoadVibPhase = 0;
    this.camera.rotation.z = 0;
    this.playerWpIdx = wpIdx;
    this.prevPlayerX = wp.x;
    this.prevPlayerZ = wp.z;
    this.collisionSparks?.reset();
    this.smokeSystem?.reset();
    this.tireSmokeSystem?.reset();
    this.exhaustFlames?.reset();
    this.lastTelemetryEmit = 0;
    this.cameraTransitionActive = true;
    this.autoOffTrackTimer = 0;
    this.autoBelowTrackTimer = 0;
    this.autoStuckOutTimer = 0;
    this.autoRecoverCooldown = 1.2;
    return true;
  }

  /** Instant upright recovery in place when flipped/tilted in Rapier (preserves position & race progress). */
  public rightCar(): boolean {
    if (!this.controller || this.disposed) return false;
    const didRight = this.controller.rightVehicle();
    if (didRight) {
      this.camStableYaw = this.controller.yaw;
      this.camFollowYaw = this.controller.yaw;
      this.camRolloverBlend = 0;
      this.bodyScrapeSparkCooldown = 0;
      this.bodyScrapeSmokeCooldown = 0;
      this.lastTelemetryEmit = 0;
    }
    return didRight;
  }

  private applyGraphicsQuality(): void {
    const preset = this.graphicsPreset;

    // Resolution: base scaling follows the selected preset; dynamic resolution resets cleanly.
    this.drsShadowThrottled = false;
    this.drsShadowsDisabled = false;
    this.drsGlowDisabled = false;
    this.drsBloomDisabled = false;
    this.drsRatio = 1;
    this.drsWarmupSec = 0.9;
    this.drsCooldownSec = 0;
    this.drsLowPerfSec = 0;
    this.drsHighPerfSec = 0;
    this.drsStepsCache = DRS_STEPS.filter((step) => step >= preset.drsFloor - 0.001);
    this.engine.setHardwareScalingLevel(this.getBaseHardwareScalingLevel());

    // Color grading / tone mapping (shared by the rendering pipeline and the scene).
    const ip = this.scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = preset.exposure;
    ip.contrast = preset.contrast;
    ip.vignetteEnabled = preset.vignette;
    ip.vignetteWeight = preset.vignetteWeight;
    ip.vignetteStretch = 0.5;
    ip.vignetteColor = new Color4(0, 0, 0, 0);
    ip.vignetteBlendMode = ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;
    if (preset.saturation !== 0) {
      if (!this.colorCurves) {
        this.colorCurves = new ColorCurves();
      }
      this.colorCurves.globalSaturation = preset.saturation;
      this.colorCurves.globalDensity = 0;
      this.colorCurves.globalExposure = 0;
      ip.colorCurves = this.colorCurves;
      ip.colorCurvesEnabled = true;
    } else {
      ip.colorCurvesEnabled = false;
    }

    if (this.glowLayer) {
      this.glowLayer.intensity = preset.glowIntensity;
      this.glowLayer.isEnabled = preset.glow;
    }

    this.applyShadowState();

    if (this.pipeline) {
      this.pipeline.samples = 1;
      this.pipeline.fxaaEnabled = preset.fxaa;
      this.pipeline.bloomEnabled = preset.bloom;
      this.pipeline.bloomWeight = preset.bloomWeight;
      this.pipeline.bloomThreshold = preset.bloomThreshold;
      this.pipeline.bloomKernel = preset.id === 'ultra' ? 80 : 64;
      this.pipeline.bloomScale = 0.5;
      this.pipeline.sharpenEnabled = preset.sharpen;
      this.pipeline.sharpen.edgeAmount = preset.sharpenEdge;
      this.pipeline.chromaticAberrationEnabled = preset.chromaticAberration > 0;
      this.pipeline.chromaticAberration.aberrationAmount = preset.chromaticAberration;
      this.pipeline.chromaticAberration.radialIntensity = 1.0;
      this.pipeline.grainEnabled = preset.grain;
      this.pipeline.grain.intensity = preset.grainIntensity;
      this.pipeline.grain.animated = true;
      this.pipeline.prepare();
    }

    this.applyAlphaQualitySettings();
    this.syncAtmosphericEffects();
  }

  private getEffectiveFogDensity(): number {
    // Névoa desativada: sem perda de nitidez nas montanhas / horizonte.
    return 0;
  }

  private syncAtmosphericEffects(): void {
    // Sem desfoque atmosférico por profundidade e sem véu de neblina: mantém as montanhas nítidas.
    if (this.depthRenderer) {
      this.depthRenderer.enabled = false;
    }
    this.volumetricLightSystem?.setDepthTexture(null, false, 0);
  }

  private applyAlphaQualitySettings(): void {
    const preset = this.graphicsPreset;
    const hwMaxAniso = Math.max(1, this.engine.getCaps?.().maxAnisotropy ?? 4);
    const targetAniso = Math.min(preset.maxAnisotropy, hwMaxAniso);

    for (const mat of this.scene.materials) {
      if (mat instanceof PBRMaterial) {
        if (mat.albedoTexture) mat.albedoTexture.anisotropicFilteringLevel = targetAniso;
        if (mat.bumpTexture) mat.bumpTexture.anisotropicFilteringLevel = targetAniso;
        if (mat.name === 'palmCrownMat') {
          mat.alphaCutOff = preset.palmAlphaCutOff;
        }
      } else if (mat instanceof StandardMaterial) {
        if (mat.diffuseTexture) mat.diffuseTexture.anisotropicFilteringLevel = targetAniso;
      }
    }

    const showAlphaLayers = preset.alphaLayers;
    for (const mesh of this.scene.meshes) {
      const name = mesh.name || '';
      if (name === 'shoulderSeamRibbon') {
        mesh.isVisible = showAlphaLayers;
        mesh.alphaIndex = 1;
      } else if (name === 'roadEdgeBlendRibbon') {
        mesh.isVisible = showAlphaLayers;
        mesh.alphaIndex = 2;
      } else if (name === 'trackSkidMarks') {
        mesh.alphaIndex = 3;
      } else if (name === 'dynamicSkidMarksPool') {
        mesh.alphaIndex = 4;
      } else if (
        name === 'alpineSnowfall' ||
        name === 'alpineSmokePuffs' ||
        name.startsWith('desertDustDevil_')
      ) {
        mesh.isVisible = showAlphaLayers;
      }
    }

    if (this.contactShadow) {
      this.contactShadow.alphaIndex = 5;
    }
    for (let i = 0; i < this.tireContactShadows.length; i++) {
      this.tireContactShadows[i].alphaIndex = 6;
    }
  }

  private shouldUseCsm(preset: GraphicsQualityPreset): boolean {
    return (
      CascadedShadowGenerator.IsSupported &&
      !this.isMobile &&
      !this.isSoftwareGl &&
      preset.shadowCascades >= 2 &&
      preset.shadowMaxDist > 0
    );
  }

  private createConfiguredShadowGenerator(preset: GraphicsQualityPreset): ShadowGenerator {
    const targetSize = Math.max(256, preset.shadowMapSize);
    const useCsm = this.shouldUseCsm(preset);
    this.shadowMapSize = targetSize;
    this.shadowTexelSize = (preset.shadowHalfSpan * 2) / targetSize;

    const initDarkness = 0.22 + this.dayNightState.nightFactor * 0.40;
    if (useCsm) {
      const csm = new CascadedShadowGenerator(targetSize, this.keyLight);
      csm.numCascades = Math.min(3, Math.max(2, preset.shadowCascades));
      csm.shadowMaxZ = preset.shadowMaxDist;
      csm.lambda = csm.numCascades >= 3 ? 0.85 : 0.82;
      csm.cascadeBlendPercentage = 0.08;
      csm.stabilizeCascades = true;
      csm.autoCalcDepthBounds = false;
      csm.usePercentageCloserFiltering = true;
      csm.filteringQuality = this.resolveShadowFilterQuality(preset.shadowFilterQuality);
      csm.bias = 0.00055;
      csm.normalBias = 0.032;
      csm.setDarkness(initDarkness);
      csm.splitFrustum();
      return csm;
    }

    const sg = new ShadowGenerator(targetSize, this.keyLight);
    sg.usePercentageCloserFiltering = true;
    sg.filteringQuality = this.resolveShadowFilterQuality(preset.shadowFilterQuality);
    sg.bias = 0.0004;
    sg.normalBias = Math.min(0.052, Math.max(0.020, this.shadowTexelSize * 0.72));
    sg.frustumEdgeFalloff = 0.22;
    sg.setDarkness(initDarkness);
    this.bindShadowMapSnapObserver(sg);
    return sg;
  }

  private resolveShadowFilterQuality(q: 'low' | 'medium' | 'high'): number {
    if (this.isSoftwareGl) return ShadowGenerator.QUALITY_LOW;
    if (q === 'high') return ShadowGenerator.QUALITY_HIGH;
    if (q === 'medium') return ShadowGenerator.QUALITY_MEDIUM;
    return ShadowGenerator.QUALITY_LOW;
  }

  private bindShadowMapSnapObserver(target: ShadowGenerator | null = this.shadowGenerator): void {
    if (!target || target instanceof CascadedShadowGenerator) return;
    const shadowMap = target.getShadowMap();
    if (!shadowMap) return;
    shadowMap.onBeforeBindObservable.clear();
    shadowMap.onBeforeBindObservable.add(() => {
      if (this.disposed || !this.controller) return;
      if (this.shadowGenerator instanceof CascadedShadowGenerator) return;
      const texel = this.shadowTexelSize;
      const focusPos = this.controller.pos;
      const u = Math.round(Vector3.Dot(focusPos, this.lightRight) / texel) * texel;
      const v = Math.round(Vector3.Dot(focusPos, this.lightUp) / texel) * texel;
      const w = Math.round(Vector3.Dot(focusPos, this.lightDir) / texel) * texel;
      const snapX = this.lightRight.x * u + this.lightUp.x * v + this.lightDir.x * w;
      const snapY = this.lightRight.y * u + this.lightUp.y * v + this.lightDir.y * w;
      const snapZ = this.lightRight.z * u + this.lightUp.z * v + this.lightDir.z * w;
      this.keyLight.position.set(
        snapX + this.lightOffset.x,
        snapY + this.lightOffset.y,
        snapZ + this.lightOffset.z,
      );
    });
  }

  private applyShadowState(): void {
    if (!this.shadowGenerator || !this.keyLight) return;
    const preset = this.graphicsPreset;
    const shadowsActive = preset.shadows && !this.drsShadowsDisabled;
    this.shadowsRenderingActive = shadowsActive;
    // Only switch shadow generator type on an explicit quality change (DRS must not rebuild the
    // generator/recompile every material when it sheds shadows under load).
    const wantCsm = preset.shadows && this.shouldUseCsm(preset);
    const isCsm = this.shadowGenerator instanceof CascadedShadowGenerator;

    const shadowHalfSpan = preset.shadowHalfSpan;
    this.keyLight.orthoLeft = -shadowHalfSpan;
    this.keyLight.orthoRight = shadowHalfSpan;
    this.keyLight.orthoTop = shadowHalfSpan;
    this.keyLight.orthoBottom = -shadowHalfSpan;
    this.keyLight.shadowMinZ = 25;
    this.keyLight.shadowMaxZ = wantCsm
      ? preset.shadowMaxDist
      : 195 + Math.max(0, shadowHalfSpan - 26) * 1.5;

    const targetSize = Math.max(256, preset.shadowMapSize);
    if (shadowsActive && wantCsm !== isCsm) {
      const oldGen = this.shadowGenerator;
      const prevCasters = oldGen.getShadowMap()?.renderList?.slice() ?? [];
      const nextGen = this.createConfiguredShadowGenerator(preset);
      const added = new Set<AbstractMesh>();
      for (const m of prevCasters) {
        if (m && !m.isDisposed() && !added.has(m)) {
          added.add(m);
          nextGen.addShadowCaster(m, false);
        }
      }
      for (const m of this.playerCastMeshes) {
        if (m && !m.isDisposed() && !added.has(m)) {
          added.add(m);
          nextGen.addShadowCaster(m, false);
        }
      }
      this.shadowGenerator = nextGen;
      this.worldSetShadowGenerator?.(nextGen);
      oldGen.dispose();
      this.scene.markAllMaterialsAsDirty(Constants.MATERIAL_LightDirtyFlag);
    } else if (shadowsActive && this.shadowGenerator.mapSize !== targetSize) {
      this.shadowGenerator.mapSize = targetSize;
      this.shadowMapSize = targetSize;
      this.bindShadowMapSnapObserver(this.shadowGenerator);
    }

    this.shadowTexelSize = (shadowHalfSpan * 2) / (this.shadowGenerator.mapSize || targetSize);
    this.shadowGenerator.filteringQuality = this.resolveShadowFilterQuality(
      preset.shadowFilterQuality,
    );
    if (this.shadowGenerator instanceof CascadedShadowGenerator) {
      const cascades = Math.min(3, Math.max(2, preset.shadowCascades));
      if (this.shadowGenerator.numCascades !== cascades) {
        this.shadowGenerator.numCascades = cascades;
      }
      this.shadowGenerator.shadowMaxZ = preset.shadowMaxDist;
      this.shadowGenerator.lambda = cascades >= 3 ? 0.85 : 0.82;
      this.shadowGenerator.bias = 0.00055;
      this.shadowGenerator.normalBias = 0.032;
      this.shadowGenerator.splitFrustum();
    } else {
      this.shadowGenerator.bias = 0.0004;
      this.shadowGenerator.normalBias = Math.min(
        0.052,
        Math.max(0.020, this.shadowTexelSize * 0.72),
      );
    }

    const activeZoneScale =
      this.shadowGenerator instanceof CascadedShadowGenerator
        ? Math.max(preset.shadowZoneScale, 1.35)
        : preset.shadowZoneScale;
    this.worldSetShadowZoneScale?.(activeZoneScale);

    const map = this.shadowGenerator.getShadowMap();
    if (map) {
      const rate = this.drsShadowThrottled
        ? Math.max(2, preset.shadowRefreshRate)
        : preset.shadowRefreshRate;
      // Keep shadow defines compiled in every material at all times: enabling/disabling the light
      // shadow flag or dropping the CSM would recompile all scene materials mid-race. To shed
      // shadows we simply stop refreshing the map and make the shadow factor neutral (darkness=1).
      map.refreshRate = shadowsActive ? rate : Number.POSITIVE_INFINITY;
    }
    if (!this.keyLight.shadowEnabled) {
      this.keyLight.shadowEnabled = true;
    }
    this.applyShadowDarkness();
  }

  private applyShadowDarkness(): void {
    if (!this.shadowGenerator) return;
    const shadowDarkness = this.shadowsRenderingActive
      ? 0.22 + this.dayNightState.nightFactor * 0.40
      : 1.0;
    this.shadowGenerator.setDarkness(shadowDarkness);
  }

  public setTimeOfDay(hour: number): void {
    const normalized = ((hour % 24) + 24) % 24;
    this.targetTimeOfDay = normalized;
    if (this.paused) {
      this.timeOfDay = normalized;
      this.applyDayNightCycle(true);
    }
  }

  public adjustTimeOfDay(delta: number): void {
    this.setTimeOfDay(this.targetTimeOfDay + delta);
  }

  public getNightFactor(): number {
    return this.dayNightState.nightFactor;
  }

  private applyDayNightCycle(forceSkyRedraw = false): void {
    const state = this.dayNightState;
    evaluateDayNightState(this.timeOfDay, state);

    this.scene.clearColor.r = state.clearColor.r;
    this.scene.clearColor.g = state.clearColor.g;
    this.scene.clearColor.b = state.clearColor.b;
    this.scene.clearColor.a = 1;
    this.scene.fogMode = Scene.FOGMODE_NONE;
    this.scene.fogColor.copyFrom(state.fogColor);
    this.scene.fogDensity = 0;
    this.scene.environmentIntensity = state.envIntensity;

    const nightFactor = state.nightFactor;
    this.flags.headlightsOn = nightFactor > 0.2 || this.manualHeadlightsOn;
    this.controller?.setNightFactor(nightFactor);
    this.npcManager?.setNightFactor(nightFactor);

    if (this.hemiLight) {
      this.hemiLight.diffuse.copyFrom(state.hemiDiffuse);
      this.hemiLight.groundColor.copyFrom(state.hemiGround);
      this.hemiLight.intensity = state.hemiIntensity;
    }

    this.lightDir.copyFrom(state.lightDir);
    this.lightOffset.copyFrom(state.lightOffset);
    Vector3.CrossToRef(Vector3.Up(), this.lightDir, this.lightRight);
    if (this.lightRight.lengthSquared() < 1e-6) {
      this.lightRight.set(1, 0, 0);
    } else {
      this.lightRight.normalize();
    }
    Vector3.CrossToRef(this.lightDir, this.lightRight, this.lightUp);
    this.lightUp.normalize();

    if (this.keyLight) {
      this.keyLight.direction.copyFrom(this.lightDir);
      this.keyLight.diffuse.copyFrom(state.keyDiffuse);
      this.keyLight.specular.copyFrom(state.keySpecular);
      this.keyLight.intensity = state.keyIntensity;
    }
    this.applyShadowDarkness();

    this.skyAtmosphere?.update(state, this.camera.position, forceSkyRedraw);
    this.refreshEnvironmentCubeIfNeeded();
  }

  /** Rebuilds the PBR reflection cubemap when the time of day has moved noticeably. */
  private refreshEnvironmentCubeIfNeeded(): void {
    if (this.disposed) return;
    // Never rebuild the CPU prefiltered cubemap while actively racing (causes ~45-120 ms freeze).
    if (this.racePhase === 'racing' && !this.paused) return;
    let dh = Math.abs(this.timeOfDay - this.envHourBucket);
    if (dh > 12) dh = 24 - dh;
    if (dh < 2.0) return;
    this.envHourBucket = this.timeOfDay;
    try {
      const previous = this.scene.environmentTexture;
      this.scene.environmentTexture = createSunsetEnvironmentCube(this.scene, true, this.timeOfDay);
      if (previous) previous.dispose();
    } catch {
      // ignore environment refresh failures; keep the previous cube
    }
  }

  public getFps(): number {
    return Math.round(this.engine.getFps());
  }

  public setAudioVolume(percent: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.audioVolume = clamped;
    this.soundEngine.setVolume(clamped);
  }

  public getAudioVolume(): number {
    return this.audioVolume;
  }

  public toggleAudio(enable: boolean): boolean {
    this.audioDesired = enable;
    if (enable) {
      this.soundEngine.setVolume(this.audioVolume);
      return this.soundEngine.start();
    }
    this.starterPlayedOnce = false;
    this.soundEngine.stop();
    return false;
  }

  public setPaused(paused: boolean) {
    if (this.paused === paused || this.disposed) return;
    this.paused = paused;
    const now = performance.now();
    if (paused) {
      this.pauseStartedMs = now;
      this.releaseChaseOrbitPointer();
      this.soundEngine.stop();
    } else {
      if (this.pauseStartedMs > 0) {
        const delta = now - this.pauseStartedMs;
        if (this.raceStartMs > 0) this.raceStartMs += delta;
        if (this.lapStartMs > 0) this.lapStartMs += delta;
      }
      this.lastTickMs = now;
      this.drsWarmupSec = Math.max(this.drsWarmupSec, 0.8);
      if (this.audioDesired) {
        this.soundEngine.start();
        this.soundEngine.resumeIfSuspended();
      }
      this.updateCanvasCursor();
    }
  }

  public unlockAudioIfWanted() {
    if (!this.audioDesired) return;
    this.soundEngine.start();
    this.soundEngine.resumeIfSuspended();
    if (!this.starterPlayedOnce && Math.abs(this.controller?.speed ?? 0) < 1.5) {
      this.starterPlayedOnce = true;
      this.soundEngine.playEngineStart();
    }
  }

  public startRaceCountdown() {
    if (this.racePhase !== 'ready' || this.disposed) return;
    this.unlockAudioIfWanted();
    this.racePhase = 'countdown';
    this.countdownElapsed = 0;
    this.litRedLights = 1;
    this.greenFlashTimer = 0;
    // Snapshot do enquadramento de largada → a câmera desliza suave para a chase durante o countdown.
    this.preRaceFromPos.copyFrom(this.camera.position);
    this.preRaceFromTarget.copyFrom(this.camera.target);
    this.preRaceFromValid = true;
    this.preRaceCamMode = 'blend';
    this.startGantryLights?.setState('countdown', 1, false, {
      lapTimeMs: 0,
      totalRaceMs: 0,
      bestLapMs: null,
      lap: 1,
      totalLaps: this.totalLaps,
      position: this.latestTelemetry?.position ?? 1,
      totalRacers: this.latestTelemetry?.totalRacers ?? 5,
      speedKmh: 0,
      raceFinished: false,
    });
    this.soundEngine.playStartLightTone(false);
  }

  /**
   * Snapshot de chegada: gap aproximado de cada carro em relação ao jogador,
   * contagem de carros que cruzaram, margem de vitória e metadados de conquista.
   *
   * Fórmula do gap (aprox., ±50–150 ms):
   *   dProg    = totalProgress_carro − totalProgress_jogador   (voltas normalizadas)
   *   dMetros  = dProg × comprimentoDaVolta (getCircuitLength)
   *   ritmoMs  = totalProgress_carro × comprimentoDaVolta / tempoTotalDoJogador (m/s)
   *   gapMs    = dMetros / ritmoMs × 1000  → positivo = atrás do jogador; negativo = à frente
   * O ritmo é a velocidade média do próprio carro na corrida até a chegada do jogador.
   */
  private finalizeFinishTelemetry(): void {
    const lapLen = Math.max(1, getCircuitLength());
    const elapsedSec = Math.max(1, this.totalRaceMs / 1000);
    const standings = this.cachedStandings;
    const playerEntry = standings.find((e) => e.isPlayer);
    const playerProg = Math.max(0.0001, playerEntry?.totalProgress ?? 0);
    let carsFinished = 0;
    let winnerEntry: RaceStandingEntry | null = null;
    let secondEntry: RaceStandingEntry | null = null;

    for (let i = 0; i < standings.length; i++) {
      const e = standings[i];
      if (e.isPlayer) {
        e.finished = true;
        e.gapMs = 0;
        e.bestLapMs = this.bestLapMs ?? undefined;
      } else {
        e.finished = e.totalProgress >= this.totalLaps - 1e-4;
        const dProg = e.totalProgress - playerProg;
        const ownAvg = Math.max(6, (Math.max(0.05, e.totalProgress) * lapLen) / elapsedSec);
        e.gapMs = Math.round(((dProg * lapLen) / ownAvg) * 1000);
      }
      if (e.finished) carsFinished++;
      if (e.position === 1) winnerEntry = e;
      if (e.position === 2) secondEntry = e;
    }

    let fastestLapOfRace = this.bestLapMs !== null;
    if (this.bestLapMs !== null) {
      for (let i = 0; i < standings.length; i++) {
        const e = standings[i];
        if (!e.isPlayer && e.bestLapMs !== undefined && e.bestLapMs < this.bestLapMs) {
          fastestLapOfRace = false;
          break;
        }
      }
    }

    const margin =
      this.isVictory && secondEntry?.gapMs !== undefined ? Math.round(-secondEntry.gapMs) : null;
    const gapToWinner =
      !this.isVictory && winnerEntry?.gapMs !== undefined ? Math.round(-winnerEntry.gapMs) : 0;

    this.finishSummary = {
      startPosition: Math.max(1, Math.min(standings.length || 1, this.startPosition)),
      gapToWinnerMs: Math.max(0, gapToWinner),
      victoryMarginMs: margin !== null ? Math.max(0, margin) : null,
      carsFinished: Math.max(1, carsFinished),
      totalLaps: this.totalLaps,
      totalRacers: standings.length || 1,
      ledFinalLap: this.ledFinalLap || (this.isVictory && this.finalLapTracking),
      fastestLapOfRace,
      winnerName: winnerEntry?.name ?? '',
    };

    if (this.isVictory && fastestLapOfRace) {
      this.soundEngine.triggerWorldLapEvent('best');
    }
  }

  /** Celebração de vitória: torcida em euforia (greenFlash forçado) + papel picado 3D + chimes. */
  private triggerVictoryCelebration(): void {
    this.victoryCheerTimer = 9.5;
    try {
      if (!this.victoryConfetti) {
        // Papel picado: 760 partículas no desktop, 460 em mobile/SwiftShader (thin instances, 1 draw call)
        const count = this.isMobile || this.isSoftwareGl ? 460 : 760;
        this.victoryConfetti = new VictoryConfettiSystem(this.scene, count);
        if (this.glowLayer) this.glowLayer.addExcludedMesh(this.victoryConfetti.mesh);
      }
      const p = this.controller?.pos;
      const yaw = this.controller?.yaw ?? 0;
      this.victoryConfetti.burst(
        p?.x ?? 0,
        p?.y ?? 0,
        p?.z ?? 0,
        Math.sin(yaw),
        Math.cos(yaw),
      );
    } catch {
      // FX opcional: nunca deve derrubar a corrida
    }
  }

  /** DEV/QA: inicia um capotamento (modo dinâmico) para validar o visual 3D. */
  /** DEV/QA: dispara um estouro de escapamento (chamas) para inspeção visual. */
  public debugTriggerBackfire(): boolean {
    if (!this.controller) return false;
    this.playerHeatBurst = 1.0;
    return true;
  }

  public debugTriggerRollover(rollRate = 5.5): boolean {
    if (!import.meta.env.DEV || !this.controller) return false;
    this.controller.debugEnterRollover(rollRate);
    return true;
  }

  /** DEV/QA: lista colliders físicos (nós com PhysicsBody) próximos de um ponto XZ. */
  public debugCollidersNear(x: number, z: number, radius = 10): Array<Record<string, number | string>> {
    if (!import.meta.env.DEV) return [];
    const out: Array<Record<string, number | string>> = [];
    for (const n of this.scene.transformNodes) {
      const body = (n as unknown as { physicsBody?: unknown }).physicsBody;
      if (!body) continue;
      const dx = n.position.x - x;
      const dz = n.position.z - z;
      if (dx * dx + dz * dz > radius * radius) continue;
      const q = n.rotationQuaternion;
      let yawDeg = 0;
      if (q) {
        // yaw from quaternion (y-axis rotation)
        const siny = 2 * (q.w * q.y + q.x * q.z);
        const cosy = 1 - 2 * (q.y * q.y + q.x * q.x);
        yawDeg = (Math.atan2(siny, cosy) * 180) / Math.PI;
      }
      out.push({
        name: n.name,
        x: +n.position.x.toFixed(2),
        y: +n.position.y.toFixed(2),
        z: +n.position.z.toFixed(2),
        yawDeg: +yawDeg.toFixed(1),
        sx: +n.scaling.x.toFixed(2),
        sy: +n.scaling.y.toFixed(2),
        sz: +n.scaling.z.toFixed(2),
      });
    }
    out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return out;
  }

  /** DEV/QA: define a velocidade do carro (m/s) para testes de alta velocidade. */
  public debugSetSpeed(speed: number): boolean {
    if (!import.meta.env.DEV || !this.controller) return false;
    this.controller.debugSetSpeed(speed);
    return true;
  }

  /** DEV/QA: pula a largada e entra direto em modo corrida para testes locais. */
  public debugForceRacing(): boolean {
    if (!import.meta.env.DEV || !this.controller) return false;
    this.racePhase = 'racing';
    this.raceStarted = true;
    this.raceFinished = false;
    this.litRedLights = 0;
    const now = performance.now();
    this.raceStartMs = now;
    this.lapStartMs = now;
    return true;
  }

  /** DEV/QA: teleporta o carro para um ponto do circuito (t 0..1) para testes locais. */
  public debugTeleportTo(t: number, lateral = 0): boolean {
    if (!import.meta.env.DEV || !this.controller) return false;
    const p = getCurvePointAt(t);
    const tan = getCurveTangentAt(t);
    const x = p.x - tan.z * lateral;
    const z = p.z + tan.x * lateral;
    const yaw = Math.atan2(tan.x, tan.z);
    this.controller.resetPosition(x, z, yaw);
    this.hasPrevCamCarPos = false;
    this.camFollowYaw = yaw;
    this.camStableYaw = yaw;
    this.camRolloverBlend = 0;
    this.autoOffTrackTimer = 0;
    this.autoBelowTrackTimer = 0;
    this.autoStuckOutTimer = 0;
    this.autoRecoverCooldown = 1.2;
    this.lastTelemetryEmit = 0;
    return true;
  }

  /** DEV/QA: simula uma batida de outro carro no jogador. */
  public debugSimulateCarHit(opts: {
    closing: number;
    side: 'left' | 'right' | 'rear' | 'front' | 'rear-left' | 'front-right';
    otherMass?: number;
    impulse?: number;
  }): boolean {
    if (!import.meta.env.DEV || !this.controller) return false;
    this.controller.debugSimulateCarHit(opts);
    return true;
  }

  /** DEV/QA: posições atuais dos rivais (dots do radar). */
  public debugGetNpcDots(): unknown {
    return this.latestTelemetry?.npcDots ?? [];
  }

  /** DEV/QA: carros/pilotos atuais dos NPCs (para validar o sorteio do campeonato). */
  public debugGetNpcLineup(): Array<{
    npcId: number;
    driverName: string;
    carId: CarModelId;
    vehicleName: string;
    isCustomSpec: boolean;
    topSpeedKmh: number;
  }> {
    return this.npcManager?.getNpcLineup() ?? [];
  }

  /** True quando os NPCs foram criados com carros do campeonato (não o grid legado). */
  public hasCustomNpcLineup(): boolean {
    return this.npcCarAssignmentsInput.length > 0;
  }

  /** DEV/QA: estado do capotamento para validar peso/auto-desvirar. */
  public debugGetRolloverState(): unknown {
    if (!this.controller) return null;
    const st = this.controller.debugGetDynamicState();
    return {
      ...st,
      racePhase: this.racePhase,
      roadDist: distToRoadXZ(this.controller.pos.x, this.controller.pos.z),
    };
  }

  /** DEV/QA: derruba o chassi abaixo da pista para testar o auto-retorno ao circuito. */
  public debugDropBelowTrack(): boolean {
    if (!import.meta.env.DEV || !this.controller) return false;
    this.controller.debugDropBelowTrack(6);
    return true;
  }

  /** DEV/QA: dispara a celebração de vitória manualmente (para screenshot dos confetes). */
  public debugTriggerVictoryCelebration(): void {
    this.triggerVictoryCelebration();
  }

  /** DEV/QA: limpa a celebração (equivalente ao reset do reinício). */
  public debugClearVictoryCelebration(): void {
    this.victoryCheerTimer = 0;
    this.victoryConfetti?.reset();
  }

  /** DEV/QA: avança a simulação dos confetes sem depender do FPS (SwiftShader). */
  public debugAdvanceVictoryConfetti(seconds: number): void {
    if (!this.victoryConfetti || !Number.isFinite(seconds)) return;
    let remaining = Math.max(0, Math.min(12, seconds));
    while (remaining > 0.0001) {
      const step = Math.min(0.05, remaining);
      this.victoryConfetti.update(step);
      remaining -= step;
      if (!this.victoryConfetti.isActive) break;
    }
  }

  /**
   * DEV/QA: força a chegada do jogador para validar o pipeline real de fim de corrida
   * (finalizeFinishTelemetry, snapshot de standings, celebração, banner) sem rodar 3 voltas.
   */
  public debugForcePlayerFinish(): boolean {
    if (!import.meta.env.DEV || !this.npcManager || !this.controller) return false;
    const now = performance.now();
    this.racePhase = 'racing';
    this.raceStarted = true;
    this.raceStartMs = now - 245000;
    this.lapStartMs = now - 86000;
    if (this.bestLapMs === null) this.bestLapMs = 86420;
    this.playerCompletedLaps = this.totalLaps;
    this.playerCheckpointMask = 0;
    this.raceFinished = true;
    this.raceFinishRecorded = false;
    this.totalRaceMs = 245000;
    this.isVictory = false;
    this.finishSummary = null;
    return true;
  }

  public getFinishDebugState(): {
    finishSummary: RaceFinishSummary | null;
    confetti: { active: boolean; particles: number; landed: number; elapsed: number } | null;
    cheerTimer: number;
    crowdCheer: number;
    isVictory: boolean;
    position: number;
    standings: RaceStandingEntry[];
  } {
    return {
      finishSummary: this.finishSummary,
      confetti: this.victoryConfetti?.getDebugStats() ?? null,
      cheerTimer: Math.round(this.victoryCheerTimer * 100) / 100,
      crowdCheer: this.grandstandCrowd ? Math.round(this.grandstandCrowd.cheerIntensity * 1000) / 1000 : 0,
      isVictory: this.isVictory,
      position: this.finalPosition,
      standings: this.cachedStandings,
    };
  }

  public resetCar() {
    this.controller?.resetPosition();
    this.npcManager?.resetRace();
    this.destructibleWorld?.resetAll();
    this.smokeSystem?.reset();
    this.tireSmokeSystem?.reset();
    this.exhaustFlames?.reset();
    this.collisionSparks?.reset();
    this.skidMarkSystem?.reset();
    this.speedLinesSystem?.reset();
    this.speedRushSystem?.reset();
    this.speedBlurSystem?.reset();
    this.volumetricLightSystem?.reset();
    this.dragDebrisSystem?.reset();
    this.prevPlayerGear = 1;
    this.prevPlayerRpm = 840;
    this.prevPlayerThrottle = 0;
    this.prevPlayerRevBlip = false;
    this.playerBackfireCooldown = 0;
    this.playerBackfireQueue.length = 0;
    this.playerHeatBurst = 0;
    this.prevPlayerX = 0;
    this.prevPlayerZ = 0;
    this.racePhase = 'ready';
    this.countdownElapsed = 0;
    this.litRedLights = 0;
    this.greenFlashTimer = 0;
    this.raceStarted = false;
    this.raceStartMs = 0;
    this.lapStartMs = 0;
    this.bestLapMs = null;
    this.lastCompletedLapMs = 0;
    this.totalRaceMs = 0;
    this.playerCompletedLaps = 0;
    this.playerCheckpointMask = 0;
    this.raceFinished = false;
    this.raceFinishRecorded = false;
    this.finalPosition = 1;
    this.isVictory = false;
    this.finishSummary = null;
    this.startPosition = 3;
    this.finalLapTracking = false;
    this.ledFinalLap = false;
    this.npcLapStartMs.clear();
    this.npcBestLapMs.clear();
    this.npcLapFloor.clear();
    this.victoryCheerTimer = 0;
    this.victoryConfetti?.reset();
    this.lastLivePosition = 3;
    this.cachedStandings = [];
    this.lastTelemetryEmit = 0;
    this.lastGantryChronoDrawMs = 0;
    this.startGantryLights?.setChronoTimeMs(0);
    this.startGantryLights?.setState('ready', 0, false, {
      lapTimeMs: 0,
      totalRaceMs: 0,
      bestLapMs: null,
      lap: 1,
      totalLaps: this.totalLaps,
      position: 3,
      totalRacers: 5,
      speedKmh: 0,
      raceFinished: false,
    });
    const startProg = getTrackProgressFromXZ(0, 0);
    this.playerWpIdx = startProg.wpIdx;
    this.playerPrevProgress = startProg.progress;
    this.camFollowYaw = 0;
    this.camStableYaw = 0;
    this.camRolloverBlend = 0;
    this.bodyScrapeSparkCooldown = 0;
    this.bodyScrapeSmokeCooldown = 0;
    this.cameraYawLag = 0;
    this.camLatOffset = 0;
    this.camAccelOffset = 0;
    this.camTrackVibPhase = 0;
    this.camRoadVibPhase = 0;
    this.camera.rotation.z = 0;
    this.hasPrevCamCarPos = false;
    this.preRaceCamMode = 'hero';
    this.preRaceHeroTime = 0;
    this.preRaceFromValid = false;
    this.resetChaseOrbit(true);
    this.cameraTransitionActive = true;
    const startY = groundHeightAt(0, 0);
    this.keyLight?.position.set(
      this.lightOffset.x,
      startY + this.lightOffset.y,
      this.lightOffset.z,
    );
    this.shadowGenerator?.getShadowMap()?.resetRefreshCounter();
  }

  private readInput(): CarInputState {
    const throttleKey = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const brakeKey = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const leftKey = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const rightKey = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const spaceKey = this.keys.has('Space');
    const revKey = this.keys.has('KeyR');
    const slipstreamDraft =
      this.npcManager && this.controller && this.racePhase === 'racing'
        ? this.npcManager.getPlayerSlipstreamDraft(
            this.controller.pos.x,
            this.controller.pos.z,
            this.playerWpIdx,
            this.controller.speed,
          )
        : 0;

    this.rawInputBuf.throttle = Math.max(throttleKey, this.virtualInput.throttle ?? 0);
    this.rawInputBuf.brake = Math.max(brakeKey, this.virtualInput.brake ?? 0);
    this.rawInputBuf.steerInput = clamp(leftKey - rightKey + (this.virtualInput.steerInput ?? 0), -1, 1);
    this.rawInputBuf.handbrake = spaceKey || Boolean(this.virtualInput.handbrake);
    this.rawInputBuf.revBlip = revKey || Boolean(this.virtualInput.revBlip);
    this.rawInputBuf.slipstreamDraft = slipstreamDraft;
    return this.rawInputBuf;
  }

  private updateCamera(dt: number, telemetry: CarTelemetry | null) {
    if (!this.controller) return;
    const { pos, yaw, speed, latVel, slopePitchRad, slipAngleRad, smoothedLongAccel } = this.controller;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const dyCar = pos.y - this.prevCarY;
    this.prevCarY = pos.y;

    const rw = this.engine.getRenderWidth();
    const rh = Math.max(1, this.engine.getRenderHeight());
    const aspect = rw / rh;
    const isPortrait = aspect < 1.0;

    _camCurPos.copyFrom(this.camera.position);
    _camCurTarget.copyFrom(this.camera.target);

    // Shift previous camera position/target by car displacement so damping acts only on relative offset,
    // preventing speed-dependent longitudinal lag from pulling the chase camera far behind at >120 km/h.
    let carDx = 0;
    let carDy = 0;
    let carDz = 0;
    let canShiftWithCar = false;
    if (this.hasPrevCamCarPos) {
      carDx = pos.x - this.prevCamCarPos.x;
      carDy = pos.y - this.prevCamCarPos.y;
      carDz = pos.z - this.prevCamCarPos.z;
      canShiftWithCar = carDx * carDx + carDy * carDy + carDz * carDz < 100;
    }

    if (this.cameraPreset === 'chase') {
      const orbitYawDiff = Math.atan2(
        Math.sin(this.chaseOrbitYaw - this.chaseOrbitYawSmooth),
        Math.cos(this.chaseOrbitYaw - this.chaseOrbitYawSmooth),
      );
      const orbitYawAlpha = 1 - Math.exp(-16.0 * dt);
      this.chaseOrbitYawSmooth = Math.atan2(
        Math.sin(this.chaseOrbitYawSmooth + orbitYawDiff * orbitYawAlpha),
        Math.cos(this.chaseOrbitYawSmooth + orbitYawDiff * orbitYawAlpha),
      );
      if (this.chaseOrbitYaw === 0 && Math.abs(this.chaseOrbitYawSmooth) < 1e-4) {
        this.chaseOrbitYawSmooth = 0;
      }
      this.chaseOrbitPitchSmooth = damp(this.chaseOrbitPitchSmooth, this.chaseOrbitPitch, 16.0, dt);
      if (this.chaseOrbitPitch === 0 && Math.abs(this.chaseOrbitPitchSmooth) < 1e-4) {
        this.chaseOrbitPitchSmooth = 0;
      }
      this.chaseOrbitZoomSmooth = damp(this.chaseOrbitZoomSmooth, this.chaseOrbitZoom, 12.0, dt);
      if (this.chaseOrbitZoom === 0 && Math.abs(this.chaseOrbitZoomSmooth) < 1e-4) {
        this.chaseOrbitZoomSmooth = 0;
      }

      const absOrbitYaw = Math.abs(this.chaseOrbitYawSmooth);
      const absOrbitPitch = Math.abs(this.chaseOrbitPitchSmooth);
      const absOrbitZoom = Math.abs(this.chaseOrbitZoomSmooth);
      const isOrbiting =
        absOrbitYaw > 1e-4 ||
        absOrbitPitch > 1e-4 ||
        absOrbitZoom > 1e-4 ||
        this.chaseOrbitPointerId !== null;
      const lookBlendRaw = clamp(Math.max(absOrbitYaw / 0.32, absOrbitPitch / 0.24), 0, 1);
      const lookBlend = lookBlendRaw * lookBlendRaw * (3 - 2 * lookBlendRaw);

      const preRaceView = this.racePhase === 'ready';
      const isRapierRollOrAir =
        !preRaceView &&
        (this.controller.isVehicleRolloverActive() ||
          this.controller.isVehicleFlipped() ||
          this.controller.isVehicleAirborne());
      this.camRolloverBlend = damp(
        this.camRolloverBlend,
        isRapierRollOrAir ? 1 : 0,
        isRapierRollOrAir ? 7.5 : 3.4,
        dt,
      );
      if (this.camRolloverBlend < 0.002 && !isRapierRollOrAir) {
        this.camRolloverBlend = 0;
      }
      if (!isRapierRollOrAir) {
        this.camStableYaw = yaw;
      } else {
        const sc = this.controller.bodyScrapeContact;
        const travelSpd = Math.hypot(sc.vx, sc.vz);
        if (travelSpd > 3.5) {
          const travelYaw = Math.atan2(sc.vx, sc.vz);
          const td = Math.atan2(
            Math.sin(travelYaw - this.camStableYaw),
            Math.cos(travelYaw - this.camStableYaw),
          );
          this.camStableYaw += td * (1 - Math.exp(-3.2 * dt));
        }
      }
      const rb = this.camRolloverBlend;
      const horizonMix = 1 - rb;

      const slipOffset =
        preRaceView || Math.abs(speed) < 3.0
          ? 0
          : clamp(-slipAngleRad * 0.62, -0.48, 0.48) * (1 - lookBlend) * horizonMix;
      const yawForChase =
        rb > 0.001
          ? yaw +
            Math.atan2(Math.sin(this.camStableYaw - yaw), Math.cos(this.camStableYaw - yaw)) * rb
          : yaw;
      const desiredFollowYaw = yawForChase + slipOffset;
      const yawDiff = Math.atan2(
        Math.sin(desiredFollowYaw - this.camFollowYaw),
        Math.cos(desiredFollowYaw - this.camFollowYaw),
      );
      const followRate = preRaceView ? 12.0 : 9.2 * (1 - rb * 0.52);
      this.camFollowYaw += yawDiff * (1 - Math.exp(-followRate * dt));
      this.cameraYawLag = Math.atan2(
        Math.sin(this.camFollowYaw - yawForChase),
        Math.cos(this.camFollowYaw - yawForChase),
      );
      const effectiveCamYaw = this.camFollowYaw + this.chaseOrbitYawSmooth;
      const sinCam = Math.sin(effectiveCamYaw);
      const cosCam = Math.cos(effectiveCamYaw);

      const targetLatOffset =
        preRaceView || Math.abs(speed) < 2.0
          ? 0
          : clamp(-latVel * 0.10, -1.15, 1.15) * (1 - lookBlend) * horizonMix;
      this.camLatOffset = damp(this.camLatOffset, targetLatOffset, 9.0, dt);

      const maxAccelPull = 0.40;
      const targetAccelPull = preRaceView
        ? 0
        : clamp(smoothedLongAccel * 0.032, -0.18, maxAccelPull) * (1 - lookBlend) * horizonMix;
      this.camAccelOffset = damp(this.camAccelOffset, targetAccelPull, 7.0, dt);

      // Subtle upshift camera kick (pull-in + slight pitch lift)
      const camGear = telemetry?.gear ?? this.controller.gear;
      if (camGear !== this.prevCamGear) {
        if (camGear > this.prevCamGear && this.prevCamGear >= 1 && !preRaceView && Math.abs(speed) > 4) {
          this.camShiftKick = 1.0;
        }
        this.prevCamGear = camGear;
      }
      this.camShiftKick = damp(this.camShiftKick, 0, 6.5, dt);

      const baseDist = 4.75 + this.controller.spec.cameraBaseDistOffset; // +0,30 m mais distante do carro
      const portraitSideBoost = isPortrait ? 1.15 * lookBlend : 0;
      const dist = Math.max(
        2.8,
        baseDist +
          clamp(this.camAccelOffset, -0.18, maxAccelPull) +
          this.chaseOrbitZoomSmooth +
          portraitSideBoost +
          rb * 0.95 -
          this.camShiftKick * 0.16,
      );
      const baseVertAbovePivot = 1.50 - 0.66 + 0.40 + rb * 0.45; // +0,40 m acima do original (2x +0,20 m)
      const basePitch = Math.atan2(baseVertAbovePivot, baseDist);
      const orbitPitch = clamp(basePitch + this.chaseOrbitPitchSmooth, 0.02, 1.12);
      const sphereRadius = Math.hypot(dist, baseVertAbovePivot);
      const horizDist = isOrbiting ? Math.cos(orbitPitch) * sphereRadius : dist;
      const vertAbovePivot = isOrbiting ? Math.sin(orbitPitch) * sphereRadius : baseVertAbovePivot;

      const camX = pos.x - sinCam * horizDist + cosCam * this.camLatOffset;
      const camZ = pos.z - cosCam * horizDist - sinCam * this.camLatOffset;
      const behindGround = Math.max(groundHeightAt(camX, camZ), terrainBedHeightAt(camX, camZ));
      const slopeLift = Math.sin(slopePitchRad) * horizDist * (1 - lookBlend) * horizonMix;
      const minGroundClearance = isOrbiting ? 0.72 : 1.28 + rb * 0.42;
      // Attenuated chassis pitch inheritance: detach smoothly during Rapier rollover/airborne so horizon stays level
      const chaseBodyPitch = preRaceView
        ? 0
        : this.controller.visualPitchRad * (1 - lookBlend) * horizonMix;
      const rolloverCenterLift = rb * Math.max(0, this.controller.getBodyHeightAboveGround() - 0.78) * 0.65;
      const desiredCamY = Math.max(
        pos.y +
          0.68 +
          vertAbovePivot +
          rolloverCenterLift +
          chaseBodyPitch * 0.55 +
          Math.max(-0.24, slopeLift * 0.72) -
          this.camShiftKick * 0.05,
        behindGround + minGroundClearance,
      );

      const lookAhead = preRaceView ? 12.0 : (5.2 + Math.min(Math.abs(speed) * 0.03, 1.8)) * (1 - rb * 0.75);
      const lookYaw = preRaceView ? yaw : yawForChase + this.cameraYawLag * 0.52;
      const aheadX = pos.x + Math.sin(lookYaw) * lookAhead;
      const aheadZ = pos.z + Math.cos(lookYaw) * lookAhead;
      const aheadGround = Math.max(groundHeightAt(aheadX, aheadZ), terrainBedHeightAt(aheadX, aheadZ));
      const carCenterY =
        pos.y + Math.max(0.66, rb > 0.01 ? this.controller.getBodyHeightAboveGround() * 0.68 : 0.66);
      const chaseLookY = preRaceView
        ? Math.max(pos.y + 1.35, aheadGround + 1.25)
        : Math.max(
            pos.y + 0.62 - Math.sin(slopePitchRad) * 0.85 * horizonMix,
            aheadGround + 0.45,
          ) - chaseBodyPitch * 3.0;
      const blendedLookY = chaseLookY + (carCenterY - chaseLookY) * rb;
      const finalLookX = aheadX + (pos.x - aheadX) * Math.max(lookBlend, rb * 0.8);
      const finalLookY = blendedLookY + (carCenterY - blendedLookY) * lookBlend;
      const finalLookZ = aheadZ + (pos.z - aheadZ) * Math.max(lookBlend, rb * 0.8);

      _camTargetPos.set(camX, desiredCamY, camZ);
      _camLookAt.set(finalLookX, finalLookY, finalLookZ);

      if (canShiftWithCar) {
        _camCurPos.addInPlaceFromFloats(carDx, carDy, carDz);
        _camCurTarget.addInPlaceFromFloats(carDx, carDy, carDz);
      }

      const dxSnap = _camCurPos.x - _camTargetPos.x;
      const dySnap = _camCurPos.y - _camTargetPos.y;
      const dzSnap = _camCurPos.z - _camTargetPos.z;
      const teleportSnap = dxSnap * dxSnap + dySnap * dySnap + dzSnap * dzSnap > 324;

      this.camImpactShake = damp(this.camImpactShake, 0, 12.0, dt);
      this.camShakePhase += dt * 46.0;
      const shakeLat =
        this.camImpactShake > 0.005
          ? (this.camImpactSide * 0.11 + Math.sin(this.camShakePhase) * 0.075) * this.camImpactShake
          : 0;
      const shakeVert =
        this.camImpactShake > 0.005
          ? Math.cos(this.camShakePhase * 1.37) * 0.055 * this.camImpactShake
          : 0;
      const shakeRoll =
        this.camImpactShake > 0.005
          ? (this.camImpactSide * 0.020 + Math.sin(this.camShakePhase * 0.9) * 0.011) * this.camImpactShake
          : 0;

      // High-speed aero shake & on-asphalt road micro-vibration disabled so driving on asphalt
      // stays rock-steady at any speed; rumble triggers strictly off the asphalt (curbs / verge).
      const aeroLat = 0;
      const aeroVert = 0;
      const aeroRoll = 0;
      const roadVibLat = 0;
      const roadVibVert = 0;
      const roadVibRoll = 0;

      // Surface rumble: curbs (zebras) & off-road verge / side of track only
      const curbBlend = Math.max(this.controller.surfaceCurb, this.controller.curbRumble);
      const curbVibMask =
        !preRaceView && curbBlend > 0.06 && Math.abs(speed) > 2.0
          ? clamp((curbBlend - 0.06) / 0.75, 0.25, 1.0)
          : 0;
      const offRoadBlendCam = this.controller.surfaceOffRoad;
      const offRoadVibMask =
        !preRaceView && offRoadBlendCam > 0.05 && Math.abs(speed) > 2.0
          ? clamp((offRoadBlendCam - 0.05) / 0.6, 0.25, 1.0)
          : 0;
      const trackVibStrength = curbVibMask;
      let trackVibVert = 0;
      let trackVibLat = 0;
      let trackVibRoll = 0;
      if (trackVibStrength > 0 || offRoadVibMask > 0) {
        const vibFreq = 58.0 + Math.min(Math.abs(speed), 65) * 0.9;
        this.camTrackVibPhase += dt * vibFreq;
        const offSpeedScale = 0.55 + 0.45 * clamp(Math.abs(speed) / 28, 0, 1);
        trackVibVert =
          (Math.sin(this.camTrackVibPhase) * (0.016 * trackVibStrength + 0.015 * offRoadVibMask) +
            Math.sin(this.camTrackVibPhase * 0.53 + 1.1) * 0.011 * offRoadVibMask) *
          offSpeedScale *
          (1 - lookBlend);
        trackVibLat =
          Math.sin(this.camTrackVibPhase * 0.79 + 0.4) *
          (0.008 * trackVibStrength + 0.010 * offRoadVibMask) *
          offSpeedScale *
          (1 - lookBlend);
        trackVibRoll =
          Math.sin(this.camTrackVibPhase * 0.67 + 1.5) *
          (0.003 * trackVibStrength + 0.004 * offRoadVibMask) *
          offSpeedScale *
          (1 - lookBlend);
      }

      const posDampRate = isOrbiting ? 22.0 : 15.0;
      const posYDampRate = isOrbiting ? 20.0 : 17.5;
      const targetDampRate = isOrbiting ? 24.0 : 21.0;
      // Follow the car's vertical motion over bumps/crests much more closely (only a light softener)
      const vertErr = Math.abs(_camCurPos.y - _camTargetPos.y);
      const bumpVertScale = vertErr > 0.16 && Math.abs(speed) > 10 ? 0.88 : 1.0;
      const nx = teleportSnap ? _camTargetPos.x : damp(_camCurPos.x, _camTargetPos.x, posDampRate, dt);
      const ny = teleportSnap ? _camTargetPos.y : damp(_camCurPos.y, _camTargetPos.y, posYDampRate * bumpVertScale, dt);
      const nz = teleportSnap ? _camTargetPos.z : damp(_camCurPos.z, _camTargetPos.z, posDampRate, dt);
      const tx = teleportSnap ? _camLookAt.x : damp(_camCurTarget.x, _camLookAt.x, targetDampRate, dt);
      const ty = teleportSnap ? _camLookAt.y : damp(_camCurTarget.y, _camLookAt.y, targetDampRate, dt);
      const tz = teleportSnap ? _camLookAt.z : damp(_camCurTarget.z, _camLookAt.z, targetDampRate, dt);

      this.camera.setTarget(
        _camSetTarget.set(
          tx + cosCam * (shakeLat + aeroLat + roadVibLat + trackVibLat) * 0.4,
          ty + shakeVert * 0.5 + aeroVert * 0.45 + trackVibVert * 0.6 + roadVibVert * 0.5 + this.camShiftKick * 0.045,
          tz - sinCam * (shakeLat + aeroLat + roadVibLat + trackVibLat) * 0.4,
        ),
        false,
        true,
      );
      this.camera.setPosition(
        _camSetPos.set(
          nx + cosCam * (shakeLat + aeroLat + roadVibLat + trackVibLat),
          ny + shakeVert + aeroVert + trackVibVert + roadVibVert,
          nz - sinCam * (shakeLat + aeroLat + roadVibLat + trackVibLat),
        ),
      );
      this.camera.inertialAlphaOffset = 0;
      this.camera.inertialBetaOffset = 0;
      this.camera.inertialRadiusOffset = 0;

      const maxCarSpeedMs =
        this.controller.spec.gearMaxSpeeds[this.controller.spec.gearMaxSpeeds.length - 1] ?? 64.5;
      const speedNorm = preRaceView ? 0 : clamp(Math.abs(speed) / maxCarSpeedMs, 0, 1);
      const speedFov = 0.82 + (1.24 - 0.82) * Math.pow(speedNorm, 0.88);
      const rawTargetFov = clamp(speedFov, 0.82, 1.34);
      const targetFov = rawTargetFov + (0.82 - rawTargetFov) * (lookBlend * 0.65);
      this.camera.fov = damp(this.camera.fov, targetFov, 6.5, dt);

      const steerNorm = clamp(
        (telemetry?.steerDeg ?? 0) / Math.max(1, this.controller.spec.maxSteerDeg),
        -1,
        1,
      );
      const speedRollFactor = preRaceView ? 0 : clamp(Math.abs(speed) / 8.0, 0, 1);
      const latRoll = clamp(latVel * 0.010, -0.35, 0.35) * 0.030;
      // Camera inherits ~42% of the chassis/slope roll normally, but locks level to the horizon during Rapier rollover/airborne
      const chassisRollInherit = preRaceView
        ? 0
        : (this.controller.visualRollRad + this.controller.slopeRollRad) *
          0.42 *
          (1 - lookBlend) *
          horizonMix;
      const targetRollZ =
        (steerNorm * 0.030 + latRoll) * speedRollFactor * (1 - lookBlend) * horizonMix +
        chassisRollInherit +
        shakeRoll +
        aeroRoll +
        roadVibRoll +
        trackVibRoll;
      this.camera.rotation.z = damp(this.camera.rotation.z, targetRollZ, 7.5, dt);

      // --- Apresentação da largada: hero 3/4 traseiro (ready) + blend suave para a chase (countdown) ---
      if (this.preRaceCamMode === 'hero' && this.racePhase === 'ready') {
        this.preRaceHeroTime += dt;
        const drift = clamp(this.preRaceHeroTime / 16, 0, 1);
        const easedDrift = drift * drift * (3 - 2 * drift);
        // travelling lateral lento: enquadra o carro em 3/4 traseiro com o pórtico e o grid ao fundo
        const side = 2.75 - 0.65 * easedDrift;
        const behind = -5.65 + 0.25 * easedDrift;
        const height = 1.28 + 0.17 * easedDrift;
        _heroCamPos.set(
          pos.x + cosY * side + sinY * behind,
          pos.y + height,
          pos.z - sinY * side + cosY * behind,
        );
        _heroCamTarget.set(
          pos.x + sinY * 8.8 - cosY * 0.45,
          pos.y + 2.45,
          pos.z + cosY * 8.8 + sinY * 0.45,
        );
        if (!this.preRaceFromValid) {
          this.preRaceFromPos.copyFrom(this.camera.position);
          this.preRaceFromTarget.copyFrom(this.camera.target);
          this.preRaceFromValid = true;
        }
        const b = clamp(this.preRaceHeroTime / 0.85, 0, 1);
        const e = b * b * (3 - 2 * b);
        _heroBlendPos.set(
          this.preRaceFromPos.x + (_heroCamPos.x - this.preRaceFromPos.x) * e,
          this.preRaceFromPos.y + (_heroCamPos.y - this.preRaceFromPos.y) * e,
          this.preRaceFromPos.z + (_heroCamPos.z - this.preRaceFromPos.z) * e,
        );
        _heroBlendTarget.set(
          this.preRaceFromTarget.x + (_heroCamTarget.x - this.preRaceFromTarget.x) * e,
          this.preRaceFromTarget.y + (_heroCamTarget.y - this.preRaceFromTarget.y) * e,
          this.preRaceFromTarget.z + (_heroCamTarget.z - this.preRaceFromTarget.z) * e,
        );
        this.camera.setTarget(_heroBlendTarget, false, true);
        this.camera.setPosition(_heroBlendPos);
        this.camera.fov = damp(this.camera.fov, 0.80, 4.5, dt);
        this.camera.rotation.z = damp(this.camera.rotation.z, 0, 6.0, dt);
      } else if (this.preRaceCamMode === 'blend') {
        const b =
          this.racePhase === 'countdown' ? clamp(this.countdownElapsed / 1.25, 0, 1) : 1;
        const e = b * b * (3 - 2 * b);
        _heroCamPos.copyFrom(this.camera.position);
        _heroCamTarget.copyFrom(this.camera.target);
        _heroBlendPos.set(
          this.preRaceFromPos.x + (_heroCamPos.x - this.preRaceFromPos.x) * e,
          this.preRaceFromPos.y + (_heroCamPos.y - this.preRaceFromPos.y) * e,
          this.preRaceFromPos.z + (_heroCamPos.z - this.preRaceFromPos.z) * e,
        );
        _heroBlendTarget.set(
          this.preRaceFromTarget.x + (_heroCamTarget.x - this.preRaceFromTarget.x) * e,
          this.preRaceFromTarget.y + (_heroCamTarget.y - this.preRaceFromTarget.y) * e,
          this.preRaceFromTarget.z + (_heroCamTarget.z - this.preRaceFromTarget.z) * e,
        );
        this.camera.setTarget(_heroBlendTarget, false, true);
        this.camera.setPosition(_heroBlendPos);
        if (b >= 1) this.preRaceCamMode = 'chase';
      }
    } else if (this.cameraPreset === 'hood') {
      const hoodRollActive =
        this.controller.isVehicleRolloverActive() ||
        this.controller.isVehicleFlipped() ||
        this.controller.isVehicleAirborne();
      if (!hoodRollActive) {
        this.camStableYaw = yaw;
      } else {
        const sc = this.controller.bodyScrapeContact;
        if (Math.hypot(sc.vx, sc.vz) > 3.5) {
          const travelYaw = Math.atan2(sc.vx, sc.vz);
          const td = Math.atan2(
            Math.sin(travelYaw - this.camStableYaw),
            Math.cos(travelYaw - this.camStableYaw),
          );
          this.camStableYaw += td * (1 - Math.exp(-3.5 * dt));
        }
      }
      const hYaw = hoodRollActive ? this.camStableYaw : yaw;
      const hSinY = Math.sin(hYaw);
      const hCosY = Math.cos(hYaw);
      const aheadX = pos.x + hSinY * 14.0;
      const aheadZ = pos.z + hCosY * 14.0;
      const aheadGround = groundHeightAt(aheadX, aheadZ);
      const hoodBaseY = hoodRollActive
        ? Math.max(pos.y + 1.24, pos.y + this.controller.getBodyHeightAboveGround() + 0.65)
        : pos.y + 1.24;
      _camTargetPos.set(
        pos.x + (hoodRollActive ? -hSinY * 1.4 : hSinY * 0.15 + hCosY * 0.34),
        hoodBaseY,
        pos.z + (hoodRollActive ? -hCosY * 1.4 : hCosY * 0.15 - hSinY * 0.34),
      );
      _camLookAt.set(aheadX, Math.max(pos.y + 0.85, aheadGround + 0.85), aheadZ);

      if (canShiftWithCar) {
        _camCurPos.addInPlaceFromFloats(carDx, carDy, carDz);
        _camCurTarget.addInPlaceFromFloats(carDx, carDy, carDz);
      }

      const dxSnap = _camCurPos.x - _camTargetPos.x;
      const dySnap = _camCurPos.y - _camTargetPos.y;
      const dzSnap = _camCurPos.z - _camTargetPos.z;
      const teleportSnap = dxSnap * dxSnap + dySnap * dySnap + dzSnap * dzSnap > 324;

      this.camImpactShake = damp(this.camImpactShake, 0, 12.0, dt);
      this.camShakePhase += dt * 46.0;
      const hoodShakeLat =
        this.camImpactShake > 0.005
          ? (this.camImpactSide * 0.045 + Math.sin(this.camShakePhase) * 0.032) * this.camImpactShake
          : 0;
      const hoodShakeVert =
        this.camImpactShake > 0.005
          ? Math.cos(this.camShakePhase * 1.37) * 0.025 * this.camImpactShake
          : 0;
      const hoodShakeRoll =
        this.camImpactShake > 0.005
          ? (this.camImpactSide * 0.015 + Math.sin(this.camShakePhase * 0.9) * 0.008) * this.camImpactShake
          : 0;

      // Hood camera: no speed shake on asphalt; rumble strictly on curbs / off-road side of track
      const hoodRacing = this.racePhase === 'racing';
      const hoodAeroLat = 0;
      const hoodAeroVert = 0;
      const hoodAeroRoll = 0;
      const hoodCurbBlend = Math.max(this.controller.surfaceCurb, this.controller.curbRumble);
      const hoodCurbVib =
        hoodRacing && hoodCurbBlend > 0.06 && Math.abs(speed) > 2.0
          ? clamp((hoodCurbBlend - 0.06) / 0.75, 0.25, 1.0)
          : 0;
      const hoodOffRoadVib =
        hoodRacing && this.controller.surfaceOffRoad > 0.05 && Math.abs(speed) > 2.0
          ? clamp((this.controller.surfaceOffRoad - 0.05) / 0.6, 0.25, 1.0)
          : 0;
      let hoodTrackVibVert = 0;
      let hoodTrackVibLat = 0;
      let hoodTrackVibRoll = 0;
      if (hoodCurbVib > 0 || hoodOffRoadVib > 0) {
        const hvFreq = 58.0 + Math.min(Math.abs(speed), 65) * 0.9;
        this.camTrackVibPhase += dt * hvFreq;
        const hScale = 0.55 + 0.45 * clamp(Math.abs(speed) / 28, 0, 1);
        hoodTrackVibVert =
          (Math.sin(this.camTrackVibPhase) * (0.011 * hoodCurbVib + 0.010 * hoodOffRoadVib) +
            Math.sin(this.camTrackVibPhase * 0.53 + 0.7) * 0.008 * hoodOffRoadVib) *
          hScale;
        hoodTrackVibLat =
          Math.sin(this.camTrackVibPhase * 0.79 + 0.4) *
          (0.005 * hoodCurbVib + 0.007 * hoodOffRoadVib) *
          hScale;
        hoodTrackVibRoll =
          Math.sin(this.camTrackVibPhase * 0.67 + 1.5) *
          (0.002 * hoodCurbVib + 0.003 * hoodOffRoadVib) *
          hScale;
      }
      const hoodTotalLat = hoodShakeLat + hoodAeroLat + hoodTrackVibLat;
      const hoodTotalVert = hoodShakeVert + hoodAeroVert + hoodTrackVibVert;

      const nx = teleportSnap ? _camTargetPos.x : damp(_camCurPos.x, _camTargetPos.x, 14.0, dt);
      const ny = teleportSnap ? _camTargetPos.y : damp(_camCurPos.y, _camTargetPos.y, 14.0, dt);
      const nz = teleportSnap ? _camTargetPos.z : damp(_camCurPos.z, _camTargetPos.z, 14.0, dt);
      const tx = teleportSnap ? _camLookAt.x : damp(_camCurTarget.x, _camLookAt.x, 14.0, dt);
      const ty = teleportSnap ? _camLookAt.y : damp(_camCurTarget.y, _camLookAt.y, 14.0, dt);
      const tz = teleportSnap ? _camLookAt.z : damp(_camCurTarget.z, _camLookAt.z, 14.0, dt);

      this.camera.setTarget(_camSetTarget.set(tx + cosY * hoodTotalLat * 0.4, ty + hoodTotalVert * 0.5, tz - sinY * hoodTotalLat * 0.4), false, true);
      this.camera.setPosition(_camSetPos.set(nx + cosY * hoodTotalLat, ny + hoodTotalVert, nz - sinY * hoodTotalLat));
      this.camera.inertialAlphaOffset = 0;
      this.camera.inertialBetaOffset = 0;
      this.camera.inertialRadiusOffset = 0;
      const hoodMaxCarSpeedMs =
        this.controller.spec.gearMaxSpeeds[this.controller.spec.gearMaxSpeeds.length - 1] ?? 64.5;
      const hoodSpeedNorm = hoodRacing ? clamp(Math.abs(speed) / hoodMaxCarSpeedMs, 0, 1) : 0;
      const hoodFovDeg = (isPortrait ? 60 : 53) + hoodSpeedNorm * 12.5;
      this.camera.fov = damp(this.camera.fov, hoodFovDeg * DEG2RAD, 6.5, dt);
      const hoodSteerNorm = clamp(
        (telemetry?.steerDeg ?? 0) / Math.max(1, this.controller.spec.maxSteerDeg),
        -1,
        1,
      );
      const hoodTargetRoll = hoodRollActive
        ? hoodShakeRoll
        : hoodSteerNorm * 0.024 * clamp(Math.abs(speed) / 8.0, 0, 1) +
          hoodShakeRoll +
          hoodAeroRoll +
          hoodTrackVibRoll;
      this.camera.rotation.z = damp(this.camera.rotation.z, hoodTargetRoll, 8.0, dt);
    } else if (this.cameraPreset === 'overview') {
      this.camera.rotation.z = 0;
    } else if (this.cameraTransitionActive) {
      const dMul = isPortrait ? 1.28 : 1.0;
      if (this.cameraPreset === 'studio') {
        _camTargetPos.set(
          pos.x + (4.15 * cosY + 4.45 * sinY) * dMul,
          pos.y + 1.56 * (isPortrait ? 1.12 : 1.0),
          pos.z + (-4.15 * sinY + 4.45 * cosY) * dMul,
        );
        _camLookAt.set(pos.x, pos.y + 0.58, pos.z + 0.05);
      } else {
        _camTargetPos.set(
          pos.x + (2.25 * cosY + 1.95 * sinY) * dMul,
          pos.y + 0.56,
          pos.z + (-2.25 * sinY + 1.95 * cosY) * dMul,
        );
        _camLookAt.set(pos.x + 0.65 * cosY + 1.35 * sinY, pos.y + 0.36, pos.z - 0.65 * sinY + 1.35 * cosY);
      }

      const nx = damp(_camCurPos.x, _camTargetPos.x, 6.0, dt);
      const ny = damp(_camCurPos.y, _camTargetPos.y, 6.0, dt);
      const nz = damp(_camCurPos.z, _camTargetPos.z, 6.0, dt);
      const tx = damp(_camCurTarget.x, _camLookAt.x, 7.0, dt);
      const ty = damp(_camCurTarget.y, _camLookAt.y, 7.0, dt);
      const tz = damp(_camCurTarget.z, _camLookAt.z, 7.0, dt);

      this.camera.setTarget(_camSetTarget.set(tx, ty, tz), false, true);
      this.camera.setPosition(_camSetPos.set(nx, ny, nz));
      this.camera.fov = damp(this.camera.fov, (isPortrait ? 48 : 42) * DEG2RAD, 6.0, dt);
      this.camera.rotation.z = damp(this.camera.rotation.z, 0, 8.0, dt);
      if (Vector3.Distance(this.camera.position, _camTargetPos) < 0.06) {
        this.cameraTransitionActive = false;
      }
    } else if (Math.abs(speed) > 0.05 || Math.abs(dyCar) > 0.0005) {
      const dx = sinY * speed * dt;
      const dz = cosY * speed * dt;
      this.camera.target.x += dx;
      this.camera.target.y += dyCar;
      this.camera.target.z += dz;
      this.camera.rotation.z = damp(this.camera.rotation.z, 0, 8.0, dt);
    } else {
      this.camera.rotation.z = damp(this.camera.rotation.z, 0, 8.0, dt);
    }

    this.prevCamCarPos.copyFrom(pos);
    this.hasPrevCamCarPos = true;

    // Hard terrain/road clearance guard
    const camGround = Math.max(
      groundHeightAt(this.camera.position.x, this.camera.position.z),
      terrainBedHeightAt(this.camera.position.x, this.camera.position.z),
    );
    const minCamClearance =
      this.cameraPreset === 'suspension'
        ? 0.38
        : this.cameraPreset === 'chase' &&
            (Math.abs(this.chaseOrbitYawSmooth) > 1e-4 || Math.abs(this.chaseOrbitPitchSmooth) > 1e-4)
          ? 0.65
          : 0.85;
    if (this.camera.position.y < camGround + minCamClearance) {
      this.camera.setPosition(
        _camSetPos.set(this.camera.position.x, camGround + minCamClearance, this.camera.position.z),
      );
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.engine._gl as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateGantryChronoOnRender() {
    if (this.disposed || this.paused || !this.startGantryLights) return;
    const now = performance.now();
    const px = this.controller?.pos.x ?? 0;
    const pz = this.controller?.pos.z ?? 0;
    const nearGantry = Math.abs(px) < 130 && pz > -170 && pz < 170;
    // 1024x320 canvas + mipmap regeneration is expensive: ~9 Hz near the gantry, ~1.5 Hz far.
    const intervalMs = nearGantry ? 110 : 650;
    if (now - this.lastGantryChronoDrawMs < intervalMs) return;
    this.lastGantryChronoDrawMs = now;

    const elapsedMs =
      this.raceStarted && this.racePhase === 'racing'
        ? this.raceFinished
          ? this.totalRaceMs
          : this.lapStartMs > 0
            ? Math.max(0, now - this.lapStartMs)
            : 0
        : 0;
    if (!Number.isFinite(elapsedMs)) return;
    this.startGantryLights.setChronoTimeMs(elapsedMs);
  }

  private isHighDensityScreen(): boolean {
    return this.isMobile || (window.devicePixelRatio || 1) > 1.05;
  }

  private getBaseHardwareScalingLevel(): number {
    const base = this.isSoftwareGl || this.isHighDensityScreen() ? 1.2 : 1.0;
    return base * this.graphicsPreset.scaleMultiplier;
  }

  private updateDynamicResolution(rawDt: number) {
    if (this.isSoftwareGl || this.paused || document.hidden) return;
    if (rawDt <= 0 || rawDt > 0.15) return;

    if (this.drsWarmupSec > 0) {
      this.drsWarmupSec = Math.max(0, this.drsWarmupSec - rawDt);
      return;
    }
    if (this.drsCooldownSec > 0) {
      this.drsCooldownSec = Math.max(0, this.drsCooldownSec - rawDt);
    }

    const frameMs = rawDt * 1000;
    // Slower EMA (~0.45 s) so a single hitch or GC pause does not swing the resolution.
    const alpha = 1 - Math.exp(-2.0 * Math.min(rawDt, 0.05));
    this.drsAvgFrameMs += (Math.min(frameMs, 90) - this.drsAvgFrameMs) * alpha;

    if (this.drsAvgFrameMs > 17.8) {
      this.drsLowPerfSec += rawDt;
      this.drsHighPerfSec = 0;
    } else if (this.drsAvgFrameMs <= 16.2) {
      this.drsHighPerfSec += rawDt;
      this.drsLowPerfSec = 0;
    } else {
      this.drsLowPerfSec = Math.max(0, this.drsLowPerfSec - rawDt * 0.5);
      this.drsHighPerfSec = Math.max(0, this.drsHighPerfSec - rawDt * 0.5);
    }

    if (this.drsCooldownSec > 0) return;

    const preset = this.graphicsPreset;
    // Cached per preset (was filtering/allocating an array every frame).
    let steps = this.drsStepsCache;
    if (steps.length === 0) {
      steps = DRS_STEPS.filter((step) => step >= preset.drsFloor - 0.001);
      this.drsStepsCache = steps;
    }

    if (this.drsLowPerfSec >= 2.2) {
      const lowerStep = steps.find((step) => step < this.drsRatio - 0.01);
      if (lowerStep !== undefined) {
        this.drsRatio = lowerStep;
        this.engine.setHardwareScalingLevel(this.getBaseHardwareScalingLevel() / this.drsRatio);
        this.drsCooldownSec = 3.2;
      } else if (this.shadowGenerator && preset.shadows && !this.drsShadowThrottled && preset.shadowRefreshRate < 2) {
        this.drsShadowThrottled = true;
        this.applyShadowState();
        this.drsCooldownSec = 3.2;
      } else if (this.pipeline && this.pipeline.bloomEnabled && !this.drsBloomDisabled) {
        // Fade bloom to zero weight instead of toggling bloomEnabled (which rebuilds the whole
        // pipeline, dirties every material's image processing and compiles new post effects).
        this.drsBloomDisabled = true;
        this.pipeline.bloomWeight = 0;
        this.drsCooldownSec = 3.5;
      } else if (this.glowLayer && preset.glow && !this.drsGlowDisabled) {
        this.drsGlowDisabled = true;
        this.glowLayer.isEnabled = false;
        this.drsCooldownSec = 3.5;
      } else if (this.shadowGenerator && preset.shadows && !this.drsShadowsDisabled) {
        this.drsShadowsDisabled = true;
        this.applyShadowState();
        this.drsCooldownSec = 3.5;
      }
      this.drsLowPerfSec = 0;
      this.drsHighPerfSec = 0;
    } else if (this.drsHighPerfSec >= 8.0) {
      // Restore sacrificed quality slowly to prevent stutter oscillation mid-race.
      if (this.drsShadowsDisabled) {
        this.drsShadowsDisabled = false;
        this.applyShadowState();
        this.drsCooldownSec = 4.0;
      } else if (this.drsGlowDisabled) {
        this.drsGlowDisabled = false;
        if (this.glowLayer) this.glowLayer.isEnabled = preset.glow;
        this.drsCooldownSec = 4.0;
      } else if (this.drsBloomDisabled) {
        this.drsBloomDisabled = false;
        if (this.pipeline) this.pipeline.bloomWeight = preset.bloomWeight;
        this.drsCooldownSec = 4.0;
      } else if (this.drsShadowThrottled) {
        this.drsShadowThrottled = false;
        this.applyShadowState();
        this.drsCooldownSec = 4.0;
      } else if (this.drsRatio < 1) {
        let upper: number | undefined;
        for (let si = steps.length - 1; si >= 0; si--) {
          if (steps[si] > this.drsRatio + 0.01) {
            upper = steps[si];
            break;
          }
        }
        if (upper !== undefined) {
          this.drsRatio = upper;
          this.engine.setHardwareScalingLevel(this.getBaseHardwareScalingLevel() / this.drsRatio);
          this.drsCooldownSec = 4.5;
        }
      }
      this.drsHighPerfSec = 0;
      this.drsLowPerfSec = 0;
    }
  }

  private stepSimulationAndRender() {
    if (this.disposed) return;
    if (this.paused) {
      this.lastTickMs = performance.now();
      this.scene.render();
      return;
    }
    const now = performance.now();
    const rawDt = this.lastTickMs > 0 ? (now - this.lastTickMs) / 1000 : 1 / 60;
    this.lastTickMs = now;
    this.updateDynamicResolution(rawDt);
    const rawClampedDt = Math.min(Math.max(rawDt, 1 / 120), 0.05);
    // Relógio do jogo: 1 hora = 60 segundos reais (pausa apenas quando o jogo está pausado)
    this.targetTimeOfDay = (this.targetTimeOfDay + rawClampedDt / 60) % 24;
    // Transição suave ao mudar a hora manualmente (menor arco circular de 24 h)
    let hourDiff = ((this.targetTimeOfDay - this.timeOfDay + 36) % 24) - 12;
    if (Math.abs(hourDiff) < 0.0005) {
      this.timeOfDay = this.targetTimeOfDay;
    } else {
      const glide = 1 - Math.exp(-rawClampedDt * 2.2);
      hourDiff *= glide;
      this.timeOfDay = (((this.timeOfDay + hourDiff) % 24) + 24) % 24;
    }
    this.applyDayNightCycle(false);
    const dt = rawClampedDt;
    this.latestDt = dt;

    if (this.controller) {
      const rawInput = this.readInput();

      if (this.racePhase === 'countdown') {
        this.countdownElapsed += dt;
        const nextRed = Math.min(5, Math.floor(this.countdownElapsed / 0.82) + 1);
        if (nextRed > this.litRedLights) {
          this.litRedLights = nextRed;
          this.soundEngine.playStartLightTone(false);
        }
        // 5ª luz acende em 3,28 s (janela 0,82 s) → verde 0,65 s depois, com os 5 pods acesos.
        if (this.countdownElapsed >= 3.93) {
          this.racePhase = 'racing';
          this.litRedLights = 0;
          this.greenFlashTimer = 2.4;
          this.startPosition = this.lastLivePosition;
          this.raceStarted = true;
          this.raceStartMs = now;
          this.lapStartMs = now;
          this.soundEngine.playStartLightTone(true);
        }
      } else if (this.racePhase === 'racing' && this.greenFlashTimer > 0) {
        this.greenFlashTimer = Math.max(0, this.greenFlashTimer - dt);
      }
      if (this.victoryCheerTimer > 0) {
        this.victoryCheerTimer = Math.max(0, this.victoryCheerTimer - dt);
      }

      const isRacing = this.racePhase === 'racing';
      const liveLapMs = isRacing
        ? this.raceFinished
          ? this.totalRaceMs
          : this.lapStartMs > 0
            ? Math.max(0, now - this.lapStartMs)
            : 0
        : 0;
      const liveTotalMs = isRacing
        ? this.raceFinished
          ? this.totalRaceMs
          : this.raceStartMs > 0
            ? Math.max(0, now - this.raceStartMs)
            : 0
        : 0;

      const gBuf = this.gantryTelemetryBuf;
      gBuf.lapTimeMs = liveLapMs;
      gBuf.totalRaceMs = liveTotalMs;
      gBuf.bestLapMs = this.bestLapMs;
      gBuf.lap = Math.min(this.totalLaps, this.playerCompletedLaps + 1);
      gBuf.totalLaps = this.totalLaps;
      gBuf.position = this.latestTelemetry?.position ?? 1;
      gBuf.totalRacers = this.latestTelemetry?.totalRacers ?? 5;
      gBuf.speedKmh = Math.round(Math.abs(this.controller.speed) * 3.6);
      gBuf.raceFinished = this.raceFinished;
      this.startGantryLights?.setState(
        this.racePhase,
        this.litRedLights,
        isRacing && this.greenFlashTimer > 0,
        gBuf,
      );

      // Hold the car on the starting grid until green light, while allowing V8 revving with throttle or R and reactive brake lights
      let effectiveInput: CarInputState;
      let effectiveFlags: CarControlFlags = this.flags;
      if (this.racePhase !== 'racing') {
        this.effectiveInputBuf.throttle = 0;
        this.effectiveInputBuf.brake = rawInput.brake;
        this.effectiveInputBuf.steerInput = rawInput.steerInput;
        this.effectiveInputBuf.handbrake = true;
        this.effectiveInputBuf.revBlip = rawInput.revBlip || rawInput.throttle > 0.08;
        this.effectiveInputBuf.slipstreamDraft = 0;
        effectiveInput = this.effectiveInputBuf;
      } else if (this.raceFinished) {
        this.autopilotFlagsBuf.doorsOpen = this.flags.doorsOpen;
        this.autopilotFlagsBuf.headlightsOn = this.flags.headlightsOn;
        this.autopilotFlagsBuf.hazardsOn = this.flags.hazardsOn;
        this.autopilotFlagsBuf.transmissionMode = 'auto';
        this.autopilotFlagsBuf.driveMode =
          this.npcManager?.getAiDriveMode() ?? this.npcTuning.driveMode;
        effectiveFlags = this.autopilotFlagsBuf;

        if (this.npcManager) {
          this.effectiveInputBuf.throttle = this.latestInput.throttle;
          this.effectiveInputBuf.brake = this.latestInput.brake;
          this.npcManager.computePlayerAutopilotInput(
            dt,
            this.controller,
            this.effectiveInputBuf,
            this.autopilotFlagsBuf,
            this.latestInput.steerInput,
          );
        } else {
          this.effectiveInputBuf.throttle = 0;
          this.effectiveInputBuf.brake = 0.35;
          this.effectiveInputBuf.steerInput = 0;
          this.effectiveInputBuf.handbrake = false;
          this.effectiveInputBuf.revBlip = false;
          this.effectiveInputBuf.slipstreamDraft = 0;
        }
        effectiveInput = this.effectiveInputBuf;
      } else {
        effectiveInput = rawInput;
      }
      this.latestInput = effectiveInput;

      const signedPlayerU =
        this.playerCompletedLaps === 0 && this.playerCheckpointMask === 0 && this.playerPrevProgress > 0.9
          ? this.playerPrevProgress - 1
          : this.playerPrevProgress;
      const playerTotalProg = this.playerCompletedLaps + signedPlayerU;

      this.controller.prePhysicsStep(dt, effectiveInput, effectiveFlags);
      this.npcPlayerCtxBuf.x = this.controller.pos.x;
      this.npcPlayerCtxBuf.z = this.controller.pos.z;
      this.npcPlayerCtxBuf.speed = this.controller.speed;
      this.npcManager?.prePhysicsStep(
        dt,
        this.npcPlayerCtxBuf,
        this.racePhase === 'racing',
        playerTotalProg,
      );

      if (this.destructibleWorld) {
        const cmdVel = this.controller.getCommandedVelocity();
        let playerCol = this.destructibleVehiclesBuf[0];
        if (!playerCol || playerCol.id !== -1) {
          playerCol = {
            id: -1,
            x: this.controller.pos.x,
            z: this.controller.pos.z,
            prevX: this.prevPlayerX,
            prevZ: this.prevPlayerZ,
            yaw: this.controller.yaw,
            speed: this.controller.speed,
            vx: cmdVel.vx,
            vz: cmdVel.vz,
          };
          this.destructibleVehiclesBuf[0] = playerCol;
        } else {
          playerCol.x = this.controller.pos.x;
          playerCol.z = this.controller.pos.z;
          playerCol.prevX = this.prevPlayerX;
          playerCol.prevZ = this.prevPlayerZ;
          playerCol.yaw = this.controller.yaw;
          playerCol.speed = this.controller.speed;
          playerCol.vx = cmdVel.vx;
          playerCol.vz = cmdVel.vz;
        }
        let colCount = 1;
        if (this.npcManager) {
          const npcCols = this.npcManager.getDestructibleColliders();
          for (let i = 0; i < npcCols.length; i++) {
            this.destructibleVehiclesBuf[colCount++] = npcCols[i];
          }
        }
        this.destructibleVehiclesBuf.length = colCount;
        this.prevPlayerX = this.controller.pos.x;
        this.prevPlayerZ = this.controller.pos.z;

        this.destructibleWorld.step(dt, this.destructibleVehiclesBuf, (impact) => {
          if (impact.vehicleId === -1) {
            this.controller?.applyPropImpact(
              impact.speedFactor,
              impact.flatLossMs,
              impact.lateralOffsetNorm,
              impact.joltStrength,
            );
            if (impact.kind === 'lamp') {
              this.soundEngine.playPoleCrash(impact.impactSpeedMs);
              this.soundEngine.triggerWorldPropHit('lamp', impact.impactSpeedMs);
            } else if (impact.kind === 'flag') {
              this.soundEngine.playStakeHit(impact.impactSpeedMs);
              this.soundEngine.triggerWorldPropHit('banner', impact.impactSpeedMs);
            } else if (impact.kind === 'chevron' || impact.kind === 'distBoard') {
              this.soundEngine.playPoleCrash(impact.impactSpeedMs);
              this.soundEngine.triggerWorldPropHit(impact.kind, impact.impactSpeedMs);
            } else if (impact.kind === 'bollard') {
              this.soundEngine.playStakeHit(impact.impactSpeedMs);
              this.soundEngine.triggerWorldPropHit('bin', impact.impactSpeedMs);
            } else {
              // delineator → hollow PVC post
              this.soundEngine.playStakeHit(impact.impactSpeedMs);
              this.soundEngine.triggerWorldPropHit('delineator', impact.impactSpeedMs);
            }
          } else {
            this.npcManager?.applyPropSlowdown(
              impact.vehicleId,
              impact.speedFactor,
              impact.flatLossMs,
              impact.lateralOffsetNorm,
              impact.joltStrength,
            );
          }
        });
      }
    }

    const npcShadowRange =
      this.shadowGenerator instanceof CascadedShadowGenerator
        ? this.graphicsPreset.shadowMaxDist
        : this.graphicsPreset.shadowHalfSpan + 6;
    this.npcManager?.updateShadowCasters(
      this.controller?.pos.x ?? 0,
      this.controller?.pos.z ?? 0,
      this.shadowGenerator,
      npcShadowRange,
    );
    this.physicsEngine?.setTimeStep(dt);
    this.scene.render();
  }

  private startupShaderWarmStarted = false;

  private installLateShaderWarming(): void {
    this.scene.onNewMeshAddedObservable.add((mesh) => {
      if (this.disposed) return;
      const lower = (mesh.name || '').toLowerCase();
      // Player/NPC car meshes are warmed explicitly right after mounting (and during startup).
      if (lower.startsWith('player_') || lower.startsWith('npc')) return;
      if (!this.startupShaderWarmStarted) return;
      this.lateShaderWarmMeshes.add(mesh);
      if (this.lateShaderWarmTimer) return;
      this.lateShaderWarmTimer = window.setTimeout(() => {
        this.lateShaderWarmTimer = 0;
        const list = Array.from(this.lateShaderWarmMeshes);
        this.lateShaderWarmMeshes.clear();
        void this.warmLateShaderMeshes(list);
      }, 140);
    });
  }

  private async warmLateShaderMeshes(meshes: AbstractMesh[]): Promise<void> {
    if (this.disposed || meshes.length === 0) return;
    normalizeSceneMaterials(this.scene);
    await precompileMeshes(meshes, { batchSize: 8 });
    if (this.disposed) return;
    freezeStaticWorld(this.scene);
  }

  private startLoop() {
    this.lastTickMs = performance.now();
    if (this.isSoftwareGl) {
      const softTick = () => {
        if (this.disposed) return;
        this.stepSimulationAndRender();
        this.afterDraw(softTick);
      };
      this.frameId = window.setTimeout(softTick, 16);
    } else {
      this.engine.runRenderLoop(() => {
        this.stepSimulationAndRender();
      });
    }
  }

  public dispose() {
    this.disposed = true;
    clearTimeout(this.frameId);
    clearTimeout(this.lateShaderWarmTimer);
    this.lateShaderWarmMeshes.clear();
    this.engine.stopRenderLoop();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDown);
    this.canvas.removeEventListener('pointermove', this.onCanvasPointerMove);
    this.canvas.removeEventListener('pointerup', this.onCanvasPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onCanvasPointerUp);
    this.canvas.removeEventListener('dblclick', this.onCanvasDoubleClick);
    this.canvas.removeEventListener('wheel', this.onCanvasWheel);
    this.canvas.removeEventListener('contextmenu', this.onCanvasContextMenu);

    this.controller?.dispose();
    this.controller = null;
    this.npcManager?.dispose();
    this.npcManager = null;
    for (const container of this.carContainers.values()) {
      container.dispose();
    }
    this.carContainers.clear();
    this.destructibleWorld?.dispose();
    this.smokeSystem?.dispose();
    this.tireSmokeSystem?.dispose();
    this.tireSmokeSystem = null;
    this.exhaustFlames?.dispose();
    this.exhaustFlames = null;
    this.streetLampLights?.dispose();
    this.streetLampLights = null;
    this.grandstandCrowd?.dispose();
    this.grandstandCrowd = null;
    this.victoryConfetti?.dispose();
    this.victoryConfetti = null;
    this.collisionSparks?.dispose();
    this.collisionSparks = null;
    this.skidMarkSystem?.dispose();
    this.skidMarkSystem = null;
    this.speedLinesSystem?.dispose();
    this.speedLinesSystem = null;
    this.speedRushSystem?.dispose();
    this.speedRushSystem = null;
    this.speedBlurSystem?.dispose();
    this.speedBlurSystem = null;
    this.volumetricLightSystem?.dispose();
    this.volumetricLightSystem = null;
    if (this.depthRenderer) {
      this.scene.disableDepthRenderer(this.camera);
      this.depthRenderer = null;
    }
    this.dragDebrisSystem?.dispose();
    this.dragDebrisSystem = null;
    this.wheelMotionBlur.dispose();
    this.soundEngine.dispose();
    this.glowLayer?.dispose();
    this.pipeline?.dispose();
    this.shadowGenerator?.dispose();
    this.scene.dispose();
    this.engine.dispose();
    if (this.canvas.parentNode === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}
