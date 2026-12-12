import '@babylonjs/loaders/glTF';
import {
  AbstractMesh,
  ArcRotateCamera,
  AssetContainer,
  Color3,
  Color4,
  Constants,
  DefaultRenderingPipeline,
  DirectionalLight,
  DynamicTexture,
  Engine,
  GlowLayer,
  HavokPlugin,
  HemisphericLight,
  ImageProcessingConfiguration,
  LoadAssetContainerAsync,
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
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import havokWasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import {
  CAR_SPECS,
  CarControlFlags,
  type CarHandlingTuning,
  CarInputState,
  type CarModelId,
  CarTelemetry,
  ChallengerMechanicsController,
  DEFAULT_HANDLING_TUNING,
  extractCarRig,
  isCarShadowCasterMesh,
  normalizeHandlingTuning,
  type RacePhase,
  type RaceStandingEntry,
} from './carMechanics';
import {
  type DestructibleVehicleCollider,
  DestructibleWorldManager,
} from './destructibleProps';
import { type ExhaustVehicleSource, VolumetricExhaustSmokeSystem } from './exhaustSmoke';
import {
  driveSurfaceHeightAtToRef,
  type DriveSurfaceSample,
  getTrackProgressFromXZ,
  groundHeightAt,
  terrainBedHeightAt,
} from './mapLayout';
import {
  DEFAULT_NPC_TUNING,
  normalizeNpcTuning,
  NpcRacerManager,
  type NpcTuningConfig,
} from './npcRacers';
import { CollisionSparksSystem } from './collisionSparks';
import { type AudioListenerState, V8SoundEngine } from './soundEngine';
import { SkidMarkSystem, type SkidVehicleSource } from './skidMarks';
import { SpeedLinesSystem } from './speedLines';
import { createProceduralBajaBuggyRoot } from './bajaBuggyProcedural';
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
} from './worldMap';

export type CameraPreset = 'chase' | 'hood' | 'studio' | 'suspension';

export interface StudioSceneCallbacks {
  onLoaded: () => void;
  onError: (msg: string) => void;
  onTelemetry: (telemetry: CarTelemetry) => void;
  onContextLost: (lost: boolean) => void;
}

const DEG2RAD = Math.PI / 180;
const _camTargetPos = new Vector3();
const _camLookAt = new Vector3();
const _camCurPos = new Vector3();
const _camCurTarget = new Vector3();
const _camSetPos = new Vector3();
const _camSetTarget = new Vector3();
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

export class ChallengerStudioScene {
  private container: HTMLElement;
  private callbacks: StudioSceneCallbacks;
  private isSoftwareGl: boolean;
  private isMobile: boolean;
  private useFxaaPipeline: boolean;
  private canvas: HTMLCanvasElement;
  private engine: Engine;
  private scene: Scene;
  private camera: ArcRotateCamera;
  private physicsEngine: ReturnType<Scene['getPhysicsEngine']> = null;
  private pipeline: DefaultRenderingPipeline | null = null;
  private glowLayer: GlowLayer | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private hemiLight!: HemisphericLight;
  private keyLight!: DirectionalLight;
  private lightDir = INITIAL_SUN_DIR.clone();
  private lightRight = Vector3.Cross(Vector3.Up(), INITIAL_SUN_DIR).normalize();
  private lightUp = Vector3.Cross(INITIAL_SUN_DIR, Vector3.Cross(Vector3.Up(), INITIAL_SUN_DIR).normalize()).normalize();
  private lightOffset = new Vector3(68.45, 27.38, -74.77);
  private contactShadow!: Mesh;
  private contactShadowOffsetZ = 0;
  private waterTex: DynamicTexture | null = null;
  private waterBumpTex: DynamicTexture | null = null;
  private skyMat: ShaderMaterial | null = null;
  private hazeMats: ShaderMaterial[] = [];
  private skyAtmosphere: SkyAtmosphereController | null = null;
  private timeOfDay = 17.5;
  private readonly dayNightState: DayNightState = createEmptyDayNightState();
  private elapsedSec = 0;

  private smokeSystem: VolumetricExhaustSmokeSystem | null = null;
  private collisionSparks: CollisionSparksSystem | null = null;
  private skidMarkSystem: SkidMarkSystem | null = null;
  private speedLinesSystem: SpeedLinesSystem | null = null;
  private prevPlayerGear = 1;
  private prevPlayerRpm = 840;
  private prevPlayerThrottle = 0;
  private prevPlayerRevBlip = false;
  private playerBackfireCooldown = 0;
  private lastVisualBackfireMs = 0;
  private playerBackfireQueue: Array<{ fireAtMs: number; intensity: number }> = [];
  private playerHeatBurst = 0;

  private controller: ChallengerMechanicsController | null = null;
  private selectedCarId: CarModelId = 'challenger';
  private pendingCarId: CarModelId = 'challenger';
  private carContainers = new Map<CarModelId, AssetContainer>();
  private useProceduralBaja = true;
  private playerCastMeshes: AbstractMesh[] = [];
  private playerGlowExcludedMeshes: Mesh[] = [];
  private wheelMotionBlurDiscs: Array<{
    mesh: Mesh;
    isFront: boolean;
    sideSign: number;
  }> = [];
  private wheelMotionBlurTex: DynamicTexture | null = null;
  private wheelMotionBlurFrontMat: StandardMaterial | null = null;
  private wheelMotionBlurRearMat: StandardMaterial | null = null;
  private wheelSpinFrontRad = 0;
  private wheelSpinRearRad = 0;
  private npcManager: NpcRacerManager | null = null;
  private destructibleWorld: DestructibleWorldManager | null = null;
  private startGantryLights: StartGantryLightsController | null = null;
  private worldProximityCull: ((playerX: number, playerZ: number) => void) | null = null;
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
  private npcTuning: NpcTuningConfig = normalizeNpcTuning(DEFAULT_NPC_TUNING);
  private keys = new Set<string>();
  private virtualInput: Partial<CarInputState> = {};
  private lastThrottleTapMs = 0;
  private doubleTapNitroLatched = false;
  private readonly rawInputBuf: CarInputState = {
    throttle: 0,
    brake: 0,
    steerInput: 0,
    handbrake: false,
    revBlip: false,
    nitro: false,
    slipstreamDraft: 0,
  };

  private frameId = 0;
  private lastTickMs = 0;
  private disposed = false;
  private lastTelemetryEmit = 0;
  private lastEmittedPhase: RacePhase = 'ready';
  private lastEmittedLights = 0;
  private lastEmittedSteerSign = 0;
  private lastEmittedThrottleActive = false;
  private lastEmittedBrakeActive = false;
  private lastLivePosition = 1;
  private cachedStandings: RaceStandingEntry[] = [];
  private exhaustSourcesBuf: ExhaustVehicleSource[] = [];
  private skidSourcesBuf: SkidVehicleSource[] = [];
  private destructibleVehiclesBuf: DestructibleVehicleCollider[] = [];
  private prevCarY = groundHeightAt(0, 0);
  private camFollowYaw = 0;
  private cameraYawLag = 0;
  private camLatOffset = 0;
  private camAccelOffset = 0;
  private camNitroFov = 0;
  private camImpactShake = 0;
  private camImpactSide = 0;
  private camShakePhase = 0;
  private camTrackVibPhase = 0;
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
    nitro: false,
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
    nitro: false,
  };
  private latestDt = 1 / 60;
  private latestRealDt = 1 / 60;
  private finishTimeScale = 1.0;
  private finishElapsed = 0;
  private finishOrbitAngle = 0;
  private finishOrbitInitialized = false;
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
  private paused = false;
  private pauseStartedMs = 0;
  private lastGantryChronoDrawMs = 0;
  private drsRatio = 1;
  private drsWarmupSec = 1.6;
  private drsCooldownSec = 0;
  private drsAvgFrameMs = 16.67;
  private drsLowPerfSec = 0;
  private drsHighPerfSec = 0;

  constructor(container: HTMLElement, callbacks: StudioSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.isMobile =
      /Mobi|Android|iPhone|iPad|Tablet|Mobile/i.test(navigator.userAgent) ||
      window.innerWidth < 1024 ||
      (navigator.maxTouchPoints ?? 0) > 0;

    this.useFxaaPipeline = !this.isSoftwareGl && !this.isMobile;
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
    this.scene.useRightHandedSystem = true;
    this.scene.skipPointerMovePicking = true;
    this.scene.clearColor = new Color4(0.91, 0.61, 0.42, 1);

    // --- NEBLINA EXPONENCIAL (HORIZONTE DOURADO) ---
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = Color3.FromHexString('#e89b6b');
    this.scene.fogDensity = 0.0014;

    this.scene.environmentTexture = createSunsetEnvironmentCube(
      this.scene,
      this.isMobile || this.isSoftwareGl,
    );
    this.scene.environmentIntensity = 0.342;

    // --- TONE MAPPING E PÓS-PROCESSAMENTO NATIVO ---
    this.scene.imageProcessingConfiguration.toneMappingEnabled = true;
    this.scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    this.scene.imageProcessingConfiguration.exposure = 1.12;
    this.scene.imageProcessingConfiguration.contrast = 1.02;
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
      const hemi = new HemisphericLight('hemiLight', new Vector3(0, 1, 0), this.scene);
      hemi.diffuse = Color3.FromHexString('#8c6bb1');
      hemi.groundColor = Color3.FromHexString('#352538');
      hemi.intensity = 0.7695;
      this.hemiLight = hemi;

      this.keyLight = new DirectionalLight('sunLight', this.lightDir.clone(), this.scene);
      this.keyLight.position = this.lightOffset.clone();
      this.keyLight.diffuse = Color3.FromHexString('#ffaa55');
      this.keyLight.specular = Color3.FromHexString('#ffcc88');
      this.keyLight.intensity = 3.146;
      this.keyLight.autoUpdateExtends = false;
      this.keyLight.shadowOrthoScale = 0;
      this.keyLight.shadowMinZ = 35;
      this.keyLight.shadowMaxZ = 165;
      const shadowHalfSpan = 14;
      this.keyLight.orthoLeft = -shadowHalfSpan;
      this.keyLight.orthoRight = shadowHalfSpan;
      this.keyLight.orthoTop = shadowHalfSpan;
      this.keyLight.orthoBottom = -shadowHalfSpan;

      if (!this.isSoftwareGl) {
        const shadowMapSize = 512;
        const shadowTexelSize = (shadowHalfSpan * 2) / shadowMapSize;
        this.shadowGenerator = new ShadowGenerator(shadowMapSize, this.keyLight);
        this.shadowGenerator.usePercentageCloserFiltering = true;
        this.shadowGenerator.filteringQuality = ShadowGenerator.QUALITY_LOW;
        this.shadowGenerator.bias = 0.0012;
        this.shadowGenerator.normalBias = 0.048;
        this.shadowGenerator.setDarkness(0.0);

        const shadowMap = this.shadowGenerator.getShadowMap();
        if (shadowMap) {
          shadowMap.refreshRate = 1;
          shadowMap.onBeforeBindObservable.add(() => {
            if (this.disposed || !this.controller) return;
            const leader =
              this.raceFinished && !this.isVictory ? this.npcManager?.getLeaderPose() : null;
            const focusPos = leader
              ? _camSetTarget.set(leader.x, leader.y, leader.z)
              : this.controller.pos;
            const u = Math.round(Vector3.Dot(focusPos, this.lightRight) / shadowTexelSize) * shadowTexelSize;
            const v = Math.round(Vector3.Dot(focusPos, this.lightUp) / shadowTexelSize) * shadowTexelSize;
            const w = Math.round(Vector3.Dot(focusPos, this.lightDir) / shadowTexelSize) * shadowTexelSize;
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
      }

      // 3. Build 3.7 km circuit, bridge, terrain, landmarks & Havok static colliders
      const maxAniso = this.isMobile ? 2 : 4;
      const world = buildDrivingWorld(
        this.scene,
        maxAniso,
        this.isMobile,
        this.isSoftwareGl,
        this.shadowGenerator,
      );
      this.destructibleWorld = world.destructibleWorld;
      this.startGantryLights = world.startGantryLights;
      this.worldProximityCull = world.updateProximityCulling;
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
        if (this.glowLayer && m instanceof Mesh && this.shouldGlowMesh(m)) {
          this.glowLayer.addIncludedOnlyMesh(m);
        }
      });

      // --- 7. SOMBRA DE CONTATO NO CHÃO (BLOB SHADOW) ---
      this.contactShadow = criarSombraContato(this.scene, 2.78, 5.6);
      this.contactShadow.position.set(0, 0.02, 0);
      this.contactShadow.rotationQuaternion = Quaternion.Identity();

      // 5. Volumetric GLSL exhaust & drift smoke system (player + all 4 rivals)
      this.smokeSystem = new VolumetricExhaustSmokeSystem(
        this.scene,
        maxAniso,
        this.isMobile,
        this.isSoftwareGl,
      );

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

      // 3. Peripheral high-speed wind streaks (> 115 km/h)
      this.speedLinesSystem = new SpeedLinesSystem(this.scene);

      // --- 5 & 6. GLOW LAYER + PÓS-PROCESSAMENTO (Otimizado: apenas malhas emissivas, 256x256, 1 amostra) ---
      if (this.useFxaaPipeline) {
        const supportsHalfFloat = Boolean(this.engine.getCaps().textureHalfFloatRender);
        this.glowLayer = new GlowLayer('glow', this.scene, {
          mainTextureFixedSize: 256,
          blurKernelSize: 10,
          mainTextureSamples: 1,
          mainTextureType: supportsHalfFloat
            ? Constants.TEXTURETYPE_HALF_FLOAT
            : Constants.TEXTURETYPE_UNSIGNED_BYTE,
        });
        this.glowLayer.setExcludedByDefault(true);
        this.glowLayer.intensity = 0.6;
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
          if (!this.shouldGlowMesh(mesh)) {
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
        this.syncGlowLayerMeshes();

        this.pipeline = new DefaultRenderingPipeline(
          'studioPipeline',
          supportsHalfFloat,
          this.scene,
          [this.camera],
          false,
        );
        this.pipeline.samples = 1;
        this.pipeline.fxaaEnabled = true;
        this.pipeline.bloomEnabled = false;
        this.pipeline.sharpenEnabled = false;
        this.pipeline.prepare();
        this.pipeline.automaticBuild = true;
      }

      // 7. Load 1970 Dodge Challenger R/T GLB once and instantiate Player + 4 NPCs
      const container = await LoadAssetContainerAsync(CAR_SPECS.challenger.glbPath, this.scene);
      if (this.disposed) {
        container.dispose();
        return;
      }
      this.carContainers.set('challenger', container);
      this.mountPlayerCar('challenger', container);
      this.npcManager = new NpcRacerManager(
        this.scene,
        container,
        this.shadowGenerator,
        this.isSoftwareGl,
        this.npcTuning,
      );
      this.syncGlowLayerMeshes();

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
      this.callbacks.onLoaded();
      this.startLoop();
    } catch (err) {
      if (!this.disposed) {
        console.error('Failed to initialize Babylon + Havok scene:', err);
        this.callbacks.onError('Falha ao inicializar o motor 3D e física Havok.');
      }
    }
  }

  private onAfterPhysicsStep() {
    if (!this.controller || this.disposed) return;

    const dt = this.latestDt;
    const input = this.latestInput;
    const now = performance.now();

    const effectiveFlags = this.raceFinished ? this.autopilotFlagsBuf : this.flags;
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
      brakeAct !== this.lastEmittedBrakeActive;
    const isIdleReady =
      this.racePhase === 'ready' &&
      telemetry.speedKmh === 0 &&
      Math.abs(telemetry.steerDeg) < 0.5 &&
      !throttleAct &&
      !brakeAct &&
      !telemetry.nitroActive;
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
        if (lapMs > 5000 && (this.bestLapMs === null || lapMs < this.bestLapMs)) {
          this.bestLapMs = lapMs;
        }
        this.playerCompletedLaps += 1;
        this.playerCheckpointMask = 0;

        if (this.playerCompletedLaps >= this.totalLaps && !this.raceFinished) {
          this.raceFinished = true;
          this.totalRaceMs = this.raceStartMs > 0 ? now - this.raceStartMs : 0;
        } else if (!this.raceFinished) {
          this.soundEngine.playLapChime(false);
        }
      } else if (this.playerCompletedLaps === 0 && this.playerPrevProgress > 0.9 && rawU < 0.15) {
        this.playerCheckpointMask = 0;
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

      const needsStandingsUpdate =
        willEmitTelemetry ||
        (this.raceFinished && !this.raceFinishRecorded) ||
        this.cachedStandings.length === 0;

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
          },
        ];
        for (let i = 0; i < rawDots.length; i++) {
          const d = rawDots[i];
          standings.push({
            name: d.name,
            colorHex: d.colorHex,
            isPlayer: false,
            position: 1,
            totalProgress: d.totalProgress,
          });
        }
        standings.sort((a, b) => b.totalProgress - a.totalProgress);
        for (let idx = 0; idx < standings.length; idx++) {
          standings[idx].position = idx + 1;
          if (standings[idx].isPlayer) {
            this.lastLivePosition = idx + 1;
          }
        }
        this.cachedStandings = standings;
      }

      const livePos = this.lastLivePosition;
      if (this.raceFinished && !this.raceFinishRecorded) {
        this.raceFinishRecorded = true;
        this.finalPosition = livePos;
        this.isVictory = livePos === 1;
        this.soundEngine.playLapChime(this.isVictory);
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
    } else {
      telemetry.racePhase = this.racePhase;
      telemetry.countdownLights = this.litRedLights;
    }

    this.latestTelemetry = telemetry;

    const absSpeed = Math.abs(this.controller.speed);
    const burnoutSmoke =
      input.throttle > 0.65 && input.brake > 0.5
        ? 0.78
        : input.handbrake && absSpeed > 5.0
          ? 0.85
          : 0;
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
    const safeDtCam = Math.max(0.004, Math.min(0.05, this.raceFinished ? this.latestRealDt : dt));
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
      Math.max(this.controller.slipRatio, burnoutSmoke),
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
      this.controller.wallScrape,
    );
    if (telemetry.impactSpeed > 1.15) {
      this.soundEngine.playImpact(telemetry.impactSpeed, telemetry.impactLateralScrape);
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

    if (this.collisionSparks) {
      if (this.controller.pendingSpark.active) {
        this.collisionSparks.emit(this.controller.pendingSpark, true, 1.0);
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
    this.playerBackfireCooldown = Math.max(0, this.playerBackfireCooldown - dt);
    const peakShiftRpm = Math.max(telemetry.rpm, this.prevPlayerRpm);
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

    let immediateBackfireIntensity = 0;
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

    this.prevPlayerGear = telemetry.gear;
    this.prevPlayerRpm = telemetry.rpm;
    this.prevPlayerThrottle = input.throttle;
    this.prevPlayerRevBlip = input.revBlip;
    if (input.revBlip && telemetry.rpm > 3400) {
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
          driftFactor: driftSlipFactor,
          slipRatio: playerSlipRatio,
          wheelspinSlip: this.controller.wheelspinSlip,
          heatBurst: this.playerHeatBurst,
          nitroActive: this.controller.nitroActive,
          isPlayer: true,
          exhaustTipOffsets: this.controller.spec.exhaustTips,
          rearTireOffsets: this.controller.spec.rearTireSmokeOffsets,
        };
        this.exhaustSourcesBuf[0] = playerSrc;
      } else {
        playerSrc.bodyShell = this.controller.rig.bodyShell;
        playerSrc.root = this.controller.rig.root;
        playerSrc.speed = this.controller.speed;
        playerSrc.rpmNorm = rpmNorm;
        playerSrc.throttle = throttleEff;
        playerSrc.driftFactor = driftSlipFactor;
        playerSrc.slipRatio = playerSlipRatio;
        playerSrc.wheelspinSlip = this.controller.wheelspinSlip;
        playerSrc.heatBurst = this.playerHeatBurst;
        playerSrc.nitroActive = this.controller.nitroActive;
        playerSrc.exhaustTipOffsets = this.controller.spec.exhaustTips;
        playerSrc.rearTireOffsets = this.controller.spec.rearTireSmokeOffsets;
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
          }
        }
      }
      this.exhaustSourcesBuf.length = count;
      this.smokeSystem.update(dt, this.camera, this.exhaustSourcesBuf);
    }

    if (this.skidMarkSystem) {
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
    this.playerHeatBurst = Math.max(0, this.playerHeatBurst - dt * 3.8);

    // Animate sunset sky clouds & dual-layer water shimmer
    this.elapsedSec += dt;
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
    if (this.contactShadow) {
      const groundDeltaY =
        driveSurfaceHeightAtToRef(pos.x, pos.z, _groundSample).y - this.controller.rig.root.position.y;
      this.contactShadow.position.set(0, Math.max(-0.08, groundDeltaY + 0.02), this.contactShadowOffsetZ);
    }
    if (!this.shadowGenerator?.getShadowMap()) {
      this.keyLight.position.set(
        pos.x + this.lightOffset.x,
        pos.y + this.lightOffset.y,
        pos.z + this.lightOffset.z,
      );
    }
    const cullTarget =
      this.raceFinished && !this.isVictory ? this.npcManager?.getLeaderPose() : null;
    this.worldProximityCull?.(cullTarget ? cullTarget.x : pos.x, cullTarget ? cullTarget.z : pos.z);

    this.updateCamera(this.raceFinished ? this.latestRealDt : dt, telemetry);
    this.skyAtmosphere?.updateCelestialPositions(this.dayNightState, this.camera.position);

    this.updateWheelMotionBlur(dt, input);

    if (this.speedLinesSystem) {
      const rw = this.engine.getRenderWidth();
      const rh = Math.max(1, this.engine.getRenderHeight());
      const showWindLines =
        (this.cameraPreset === 'chase' || this.cameraPreset === 'hood') &&
        this.racePhase === 'racing' &&
        !this.raceFinished;
      this.speedLinesSystem.update(
        dt,
        this.camera,
        rw / rh,
        Math.abs(this.controller.speed) * 3.6,
        showWindLines,
        this.controller.nitroActive,
      );
    }

    if (willEmitTelemetry) {
      this.lastTelemetryEmit = now;
      this.lastEmittedPhase = telemetry.racePhase;
      this.lastEmittedLights = telemetry.countdownLights;
      this.lastEmittedSteerSign = steerSign;
      this.lastEmittedThrottleActive = throttleAct;
      this.lastEmittedBrakeActive = brakeAct;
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
    if (this.disposed || this.paused || this.raceFinished || this.cameraPreset !== 'chase') {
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
    if (this.disposed || this.paused || this.raceFinished || this.cameraPreset !== 'chase') {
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
    if (this.cameraPreset === 'chase' && !this.paused && !this.raceFinished) {
      this.resetChaseOrbit(false);
    }
  };

  private onCanvasWheel = (e: WheelEvent) => {
    if (this.cameraPreset !== 'chase' || this.paused || this.raceFinished || e.deltaY === 0) {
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
      if ((e.code === 'KeyW' || e.code === 'ArrowUp') && this.racePhase === 'racing') {
        const now = performance.now();
        if (now - this.lastThrottleTapMs <= 300 && (this.controller?.nitro ?? 0) > 0.15) {
          this.doubleTapNitroLatched = true;
        }
        this.lastThrottleTapMs = now;
      } else if (e.code === 'KeyS' || e.code === 'ArrowDown' || e.code === 'Space') {
        this.doubleTapNitroLatched = false;
      }
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (
      (e.code === 'KeyW' || e.code === 'ArrowUp') &&
      !this.keys.has('KeyW') &&
      !this.keys.has('ArrowUp')
    ) {
      this.doubleTapNitroLatched = false;
    }
  };

  private onBlur = () => {
    this.keys.clear();
    this.virtualInput = {};
    this.doubleTapNitroLatched = false;
    this.lastThrottleTapMs = 0;
    this.releaseChaseOrbitPointer();
  };

  private mountPlayerCar(carId: CarModelId, container: AssetContainer): ChallengerMechanicsController {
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
  ): ChallengerMechanicsController {
    const spec = CAR_SPECS[carId];
    const rig = extractCarRig(playerRoot, prefix);
    const ctrl = new ChallengerMechanicsController(rig, this.scene, this.isSoftwareGl, spec);
    ctrl.setHandlingTuning(this.handlingTuning);
    this.controller = ctrl;
    this.selectedCarId = carId;
    this.soundEngine.setVehicleProfile(carId);

    aplicarEstiloLowPoly(playerRoot.getChildMeshes(false), {
      isCarro: true,
      gerarSombra: false,
      receberSombra: false,
      shadowGenerator: null,
      preserveEmissive: true,
    });

    if (carId === 'baja_buggy') {
      const BAJA_BRIGHTNESS_BOOST = 1.3;
      const seenMats = new Set<PBRMaterial>();
      for (const mesh of playerRoot.getChildMeshes(false)) {
        const mat = mesh.material;
        if (!(mat instanceof PBRMaterial) || seenMats.has(mat)) continue;
        seenMats.add(mat);
        const matName = (mat.name || '').toLowerCase();
        if (matName.includes('glass') || matName.includes('windshield')) continue;
        mat.environmentIntensity *= BAJA_BRIGHTNESS_BOOST;
        mat.directIntensity *= BAJA_BRIGHTNESS_BOOST;
        mat.specularIntensity *= BAJA_BRIGHTNESS_BOOST;
      }
    }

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
      if (this.shouldExcludeFromGlowLayer(mesh)) {
        this.playerGlowExcludedMeshes.push(mesh);
      }
    }
    ctrl.setNightFactor(this.dayNightState.nightFactor);

    if (this.contactShadow) {
      const [cw, ch] = spec.contactShadowSize;
      this.contactShadowOffsetZ = carId === 'i30' ? 0.065 : 0;
      this.contactShadow.parent = playerRoot;
      this.contactShadow.position.set(0, 0.02, this.contactShadowOffsetZ);
      if (this.contactShadow.rotationQuaternion) {
        this.contactShadow.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
      }
      this.contactShadow.scaling.set(cw / 2.78, 1, ch / 5.6);
    }

    this.attachWheelMotionBlurDiscs(ctrl, prefix);
    return ctrl;
  }

  private ensureWheelMotionBlurResources(): void {
    if (!this.wheelMotionBlurTex) {
      const size = 256;
      const tex = new DynamicTexture(
        'wheelMotionBlurTex',
        { width: size, height: size },
        this.scene,
        true,
      );
      tex.hasAlpha = true;
      const ctx = tex.getContext();
      const cx = size * 0.5;
      const cy = size * 0.5;
      const outerR = size * 0.485;
      ctx.clearRect(0, 0, size, size);
      const img = ctx.getImageData(0, 0, size, size);
      const data = img.data;
      const smoothstep = (e0: number, e1: number, v: number) => {
        const t = clamp((v - e0) / (e1 - e0), 0, 1);
        return t * t * (3 - 2 * t);
      };

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const rNorm = Math.hypot(dx, dy) / outerR;
          const idx = (y * size + x) * 4;
          if (rNorm <= 0.17 || rNorm >= 1.0) {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
            continue;
          }

          const radFade = smoothstep(0.17, 0.28, rNorm) * (1 - smoothstep(0.82, 0.99, rNorm));
          const theta = Math.atan2(dy, dx);
          const wave5 = 0.5 + 0.5 * Math.cos(theta * 5.0 + rNorm * 0.35);
          const wave10 = 0.5 + 0.5 * Math.cos(theta * 10.0 - rNorm * 0.25);
          const microStreak = 0.5 + 0.5 * Math.sin(theta * 24.0 + rNorm * 0.5);
          const lum = Math.round(
            52 + wave5 * 74 + wave10 * 32 + microStreak * 12 + (rNorm > 0.78 ? 22 : 0),
          );
          const alpha = Math.round(255 * radFade * (0.46 + 0.36 * wave5 + 0.18 * wave10));
          data[idx] = clamp(lum - 4, 0, 255);
          data[idx + 1] = clamp(lum, 0, 255);
          data[idx + 2] = clamp(lum + 6, 0, 255);
          data[idx + 3] = clamp(alpha, 0, 255);
        }
      }
      ctx.putImageData(img, 0, 0);
      tex.update(false);
      this.wheelMotionBlurTex = tex;
    }

    const createBlurMat = (name: string): StandardMaterial => {
      const mat = new StandardMaterial(name, this.scene);
      mat.diffuseTexture = this.wheelMotionBlurTex;
      mat.useAlphaFromDiffuseTexture = true;
      mat.diffuseColor = Color3.White();
      mat.specularColor = new Color3(0.24, 0.26, 0.3);
      mat.specularPower = 48;
      mat.emissiveColor = new Color3(0.06, 0.07, 0.09);
      mat.alpha = 0;
      mat.disableDepthWrite = true;
      mat.backFaceCulling = false;
      mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
      return mat;
    };

    if (!this.wheelMotionBlurFrontMat) {
      this.wheelMotionBlurFrontMat = createBlurMat('wheelMotionBlurFrontMat');
    }
    if (!this.wheelMotionBlurRearMat) {
      this.wheelMotionBlurRearMat = createBlurMat('wheelMotionBlurRearMat');
    }
  }

  private attachWheelMotionBlurDiscs(ctrl: ChallengerMechanicsController, prefix: string): void {
    this.ensureWheelMotionBlurResources();
    this.wheelMotionBlurDiscs.length = 0;
    this.wheelSpinFrontRad = 0;
    this.wheelSpinRearRad = 0;

    const wheelSpecs: Array<{
      node: TransformNode | null;
      tag: string;
      isFront: boolean;
      isLeft: boolean;
    }> = [
      { node: ctrl.rig.wheelFL, tag: 'FL', isFront: true, isLeft: true },
      { node: ctrl.rig.wheelFR, tag: 'FR', isFront: true, isLeft: false },
      { node: ctrl.rig.wheelRL, tag: 'RL', isFront: false, isLeft: true },
      { node: ctrl.rig.wheelRR, tag: 'RR', isFront: false, isLeft: false },
    ];

    for (const w of wheelSpecs) {
      if (!w.node) continue;
      w.node.computeWorldMatrix(true);
      const invWheel = Matrix.Invert(w.node.getWorldMatrix());
      const childMeshes = w.node.getChildMeshes(false);
      let minX = Infinity;
      let maxX = -Infinity;
      for (const m of childMeshes) {
        if (!m.isVisible || m.getTotalVertices() === 0) continue;
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        for (const v of bb.vectorsWorld) {
          const localV = Vector3.TransformCoordinates(v, invWheel);
          if (localV.x < minX) minX = localV.x;
          if (localV.x > maxX) maxX = localV.x;
        }
      }

      const sign = w.isLeft ? 1 : -1;
      const cx = Number.isFinite(minX) && Number.isFinite(maxX) ? (minX + maxX) * 0.5 : 0;
      const hw =
        Number.isFinite(minX) && Number.isFinite(maxX) && maxX > minX
          ? (maxX - minX) * 0.5
          : w.isFront
            ? ctrl.spec.frontHalfTireW
            : ctrl.spec.rearHalfTireW;
      const wheelRadius = w.isFront ? ctrl.spec.frontRadius : ctrl.spec.rearRadius;
      const rimRadius = wheelRadius * (ctrl.spec.id === 'baja_buggy' ? 0.525 : 0.705);
      const discX = cx + sign * hw * 0.5;

      const disc = MeshBuilder.CreateDisc(
        `${prefix}Wheel_${w.tag}_MotionBlur`,
        {
          radius: rimRadius,
          tessellation: 32,
          sideOrientation: Mesh.DOUBLESIDE,
        },
        this.scene,
      );
      disc.parent = w.node;
      disc.position.set(discX, 0, 0);
      disc.rotation.set(0, Math.PI * 0.5, 0);
      disc.material = w.isFront ? this.wheelMotionBlurFrontMat : this.wheelMotionBlurRearMat;
      disc.isPickable = false;
      disc.receiveShadows = false;
      disc.isVisible = false;

      this.wheelMotionBlurDiscs.push({ mesh: disc, isFront: w.isFront, sideSign: sign });
      this.playerGlowExcludedMeshes.push(disc);
    }
  }

  private updateWheelMotionBlur(dt: number, input: CarInputState): void {
    const ctrl = this.controller;
    if (!ctrl || this.wheelMotionBlurDiscs.length === 0) return;

    const frontRadius = Math.max(0.15, ctrl.spec.frontRadius);
    const rearRadius = Math.max(0.15, ctrl.spec.rearRadius);
    const frontRollSpeed = input.brake > 0.65 ? ctrl.speed * 0.28 : ctrl.speed;
    const rearRollSpeed = input.handbrake ? 0 : ctrl.speed;
    const frontOmega = frontRollSpeed / frontRadius;
    const rearOmega = rearRollSpeed / rearRadius;

    this.wheelSpinFrontRad = (this.wheelSpinFrontRad + frontOmega * dt) % (Math.PI * 2);
    this.wheelSpinRearRad = (this.wheelSpinRearRad + rearOmega * dt) % (Math.PI * 2);

    const carSpeedKmh = Math.abs(ctrl.speed) * 3.6;
    const frontWheelKmh = Math.abs(frontOmega) * frontRadius * 3.6;
    const rearWheelKmh = Math.abs(rearOmega) * rearRadius * 3.6;
    const frontVisible = carSpeedKmh > 95 && frontWheelKmh > 95;
    const rearVisible = carSpeedKmh > 95 && rearWheelKmh > 95;

    if (this.wheelMotionBlurFrontMat) {
      const frontIntensity = frontVisible ? clamp((frontWheelKmh - 95) / 115, 0.04, 1) : 0;
      this.wheelMotionBlurFrontMat.alpha = 0.42 * frontIntensity;
    }
    if (this.wheelMotionBlurRearMat) {
      const rearIntensity = rearVisible ? clamp((rearWheelKmh - 95) / 115, 0.04, 1) : 0;
      this.wheelMotionBlurRearMat.alpha = 0.42 * rearIntensity;
    }

    for (let i = 0; i < this.wheelMotionBlurDiscs.length; i++) {
      const entry = this.wheelMotionBlurDiscs[i];
      const visible = entry.isFront ? frontVisible : rearVisible;
      entry.mesh.isVisible = visible;
      if (visible) {
        const spinPhase = entry.isFront ? this.wheelSpinFrontRad : this.wheelSpinRearRad;
        entry.mesh.rotation.z = entry.sideSign * spinPhase * 0.35;
      }
    }
  }

  private shouldGlowMesh(mesh: AbstractMesh): boolean {
    if (!(mesh instanceof Mesh)) return false;
    const lower = (mesh.name || '').toLowerCase();
    if (
      lower.includes('creaselines') ||
      lower.includes('road') ||
      lower.includes('terrain') ||
      lower.includes('ground') ||
      lower.includes('asphalt') ||
      lower.includes('gravel') ||
      lower.includes('verge') ||
      lower.includes('mountain') ||
      lower.includes('tree') ||
      lower.includes('palm') ||
      lower.includes('guardrail') ||
      lower.includes('barrier') ||
      lower.includes('bridge') ||
      lower.includes('building') ||
      lower.includes('carbody') ||
      lower.includes('wheel') ||
      lower.includes('tire') ||
      lower.includes('chassis') ||
      lower.includes('interior') ||
      lower.includes('door')
    ) {
      return false;
    }

    const mat = mesh.material;
    if (mat instanceof PBRMaterial) {
      if (mat.emissiveTexture) return true;
      const ec = mat.emissiveColor;
      if (ec && (ec.r > 0.05 || ec.g > 0.05 || ec.b > 0.05)) {
        return true;
      }
    }

    return (
      lower.includes('headlightlamps') ||
      lower.includes('taillightlamps') ||
      lower.includes('thirdbrake') ||
      lower.includes('markerlamps') ||
      lower.includes('rearsidemarkers') ||
      lower.includes('sigred') ||
      lower.includes('siggreen') ||
      lower.includes('gantry_led') ||
      lower.includes('podlens') ||
      lower.includes('lampbulb') ||
      lower.includes('bulb') ||
      lower.includes('delinreflectors') ||
      lower.includes('bridgebeacons') ||
      lower.includes('towerbeacon') ||
      lower.includes('lhlantern') ||
      lower.includes('dinerwin') ||
      lower.includes('dinersign') ||
      lower.includes('dinerglobe') ||
      lower.includes('dinerdial') ||
      lower.includes('destructsparks') ||
      lower.includes('_ledf') ||
      lower.includes('_ledb') ||
      lower.includes('_chronof') ||
      lower.includes('_chronob') ||
      lower.includes('_signf') ||
      lower.includes('_signb') ||
      lower.includes('towersign') ||
      lower.includes('chevpanel') ||
      lower.includes('celestialsun') ||
      lower.includes('celestialmoon')
    );
  }

  private shouldExcludeFromGlowLayer(mesh: AbstractMesh): mesh is Mesh {
    if (!(mesh instanceof Mesh)) return false;
    if (mesh.infiniteDistance) return true;

    const lower = (mesh.name || '').toLowerCase();
    const matLower = (mesh.material?.name || '').toLowerCase();
    if (
      lower.includes('creaselines') ||
      lower.includes('outline') ||
      lower.includes('blobshadow') ||
      lower.includes('headlightbeam') ||
      lower.includes('headlightcone') ||
      lower.includes('headlightflare') ||
      lower.includes('glass') ||
      lower.includes('window') ||
      lower.includes('windshield') ||
      lower.includes('vidro') ||
      matLower.includes('glass') ||
      matLower.includes('window') ||
      matLower.includes('vidro') ||
      lower.includes('skydome') ||
      lower.includes('cloud') ||
      lower.includes('smoke') ||
      lower.includes('speedline') ||
      lower.includes('motionblur') ||
      lower.includes('flame') ||
      lower.includes('collisionspark') ||
      lower.includes('skid')
    ) {
      return true;
    }

    if (
      !this.shouldGlowMesh(mesh) &&
      mesh.material &&
      typeof (mesh.material as Material).needAlphaBlendingForMesh === 'function' &&
      (mesh.material as Material).needAlphaBlendingForMesh(mesh)
    ) {
      return true;
    }

    return false;
  }

  private syncGlowLayerMeshes(): void {
    if (!this.glowLayer) return;
    for (const mesh of this.scene.meshes) {
      if (mesh instanceof Mesh && this.shouldGlowMesh(mesh)) {
        this.glowLayer.addIncludedOnlyMesh(mesh);
      }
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
    if (!container && !(carId === 'baja_buggy' && this.useProceduralBaja)) {
      if (carId === 'baja_buggy') {
        let hasGlb = false;
        try {
          const probe = await fetch(spec.glbPath, { method: 'HEAD' });
          const ct = (probe.headers.get('content-type') || '').toLowerCase();
          hasGlb = probe.ok && !ct.includes('text/html');
        } catch {
          hasGlb = false;
        }
        if (hasGlb) {
          try {
            container = await LoadAssetContainerAsync(spec.glbPath, this.scene);
            if (this.disposed) {
              container.dispose();
              return;
            }
            this.carContainers.set(carId, container);
          } catch {
            this.useProceduralBaja = true;
          }
        } else {
          this.useProceduralBaja = true;
        }
      } else {
        container = await LoadAssetContainerAsync(spec.glbPath, this.scene);
        if (this.disposed) {
          container.dispose();
          return;
        }
        this.carContainers.set(carId, container);
      }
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
    for (const entry of this.wheelMotionBlurDiscs) {
      entry.mesh.dispose();
    }
    this.wheelMotionBlurDiscs.length = 0;
    if (this.contactShadow) {
      this.contactShadow.parent = null;
    }
    this.controller?.dispose();
    this.controller = null;

    const prefix = `player_${carId}_`;
    const nextCtrl = container
      ? this.mountPlayerCar(carId, container)
      : this.mountPlayerCarRoot(
          carId,
          createProceduralBajaBuggyRoot(this.scene, prefix),
          prefix,
        );
    this.syncGlowLayerMeshes();
    nextCtrl.resetPosition();
    this.smokeSystem?.reset();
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
    this.cameraYawLag = 0;
    this.camLatOffset = 0;
    this.camAccelOffset = 0;
    this.camNitroFov = 0;
    this.camTrackVibPhase = 0;
    this.camera.rotation.z = 0;
    this.hasPrevCamCarPos = false;
    this.resetChaseOrbit(true);
    this.finishTimeScale = 1.0;
    this.finishElapsed = 0;
    this.finishOrbitAngle = 0;
    this.finishOrbitInitialized = false;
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

  public setCameraPreset(preset: CameraPreset) {
    this.cameraPreset = preset;
    this.resetChaseOrbit(true);
    if (preset === 'studio' || preset === 'suspension') {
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
    this.cameraTransitionActive = true;
    this.updateCanvasCursor();
    this.soundEngine.setCameraPerspective(preset === 'hood');
  }

  public getTimeOfDay(): number {
    return this.timeOfDay;
  }

  public setTimeOfDay(hour: number): void {
    this.timeOfDay = ((hour % 24) + 24) % 24;
    this.applyDayNightCycle(true);
  }

  public adjustTimeOfDay(delta: number): void {
    this.setTimeOfDay(this.timeOfDay + delta);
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
    this.scene.fogColor.copyFrom(state.fogColor);
    this.scene.fogDensity = state.fogDensity;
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

    this.skyAtmosphere?.update(state, this.camera.position, forceSkyRedraw);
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

  public resetCar() {
    this.controller?.resetPosition();
    this.npcManager?.resetRace();
    this.destructibleWorld?.resetAll();
    this.smokeSystem?.reset();
    this.collisionSparks?.reset();
    this.skidMarkSystem?.reset();
    this.speedLinesSystem?.reset();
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
    this.cameraYawLag = 0;
    this.camLatOffset = 0;
    this.camAccelOffset = 0;
    this.camNitroFov = 0;
    this.camTrackVibPhase = 0;
    this.virtualInput.nitro = false;
    this.doubleTapNitroLatched = false;
    this.lastThrottleTapMs = 0;
    this.camera.rotation.z = 0;
    this.hasPrevCamCarPos = false;
    this.resetChaseOrbit(true);
    this.finishTimeScale = 1.0;
    this.finishElapsed = 0;
    this.finishOrbitAngle = 0;
    this.finishOrbitInitialized = false;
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
    if (this.controller && this.controller.nitro <= 0.001) {
      this.doubleTapNitroLatched = false;
    }
    const throttleKey = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const brakeKey = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const leftKey = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const rightKey = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const spaceKey = this.keys.has('Space');
    const revKey = this.keys.has('KeyR');
    const nitroKey =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.keys.has('KeyN') ||
      this.doubleTapNitroLatched;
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
    this.rawInputBuf.nitro = nitroKey || Boolean(this.virtualInput.nitro);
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

    if (this.raceFinished) {
      this.releaseChaseOrbitPointer();
      const leaderPose = !this.isVictory ? this.npcManager?.getLeaderPose() : null;
      const winX = leaderPose ? leaderPose.x : pos.x;
      const winY = leaderPose ? leaderPose.y : pos.y;
      const winZ = leaderPose ? leaderPose.z : pos.z;
      const winYaw = leaderPose ? leaderPose.yaw : yaw;

      let winDx = 0;
      let winDy = 0;
      let winDz = 0;
      let canShiftWithWin = false;
      const jumpSq =
        (_camCurTarget.x - winX) * (_camCurTarget.x - winX) +
        (_camCurTarget.z - winZ) * (_camCurTarget.z - winZ);
      const horizToCamSq =
        (_camCurPos.x - winX) * (_camCurPos.x - winX) +
        (_camCurPos.z - winZ) * (_camCurPos.z - winZ);

      if (this.hasPrevCamCarPos) {
        winDx = winX - this.prevCamCarPos.x;
        winDy = winY - this.prevCamCarPos.y;
        winDz = winZ - this.prevCamCarPos.z;
        canShiftWithWin =
          winDx * winDx + winDy * winDy + winDz * winDz < 100 &&
          (this.finishOrbitInitialized || (jumpSq <= 144 && horizToCamSq >= 1.2));
      }

      if (!this.finishOrbitInitialized) {
        if (!canShiftWithWin || horizToCamSq < 1.2) {
          this.finishOrbitAngle = winYaw + 0.52;
        } else {
          this.finishOrbitAngle = Math.atan2(_camCurPos.x - winX, _camCurPos.z - winZ);
        }
        this.finishOrbitInitialized = true;
      }
      this.finishOrbitAngle += dt * 0.24;

      const orbitRadius = (isPortrait ? 6.8 : 5.8) + Math.sin(this.finishElapsed * 0.65) * 0.35;
      const camX = winX + Math.sin(this.finishOrbitAngle) * orbitRadius;
      const camZ = winZ + Math.cos(this.finishOrbitAngle) * orbitRadius;
      const orbitGround = Math.max(groundHeightAt(camX, camZ), terrainBedHeightAt(camX, camZ));
      const desiredCamY = Math.max(
        winY + 1.56 + Math.sin(this.finishElapsed * 0.5) * 0.22,
        orbitGround + 0.95,
      );

      _camTargetPos.set(camX, desiredCamY, camZ);
      _camLookAt.set(winX, winY + 0.72, winZ);

      if (canShiftWithWin) {
        _camCurPos.addInPlaceFromFloats(winDx, winDy, winDz);
        _camCurTarget.addInPlaceFromFloats(winDx, winDy, winDz);
      }

      const winSnap = !canShiftWithWin;
      const nx = winSnap ? _camTargetPos.x : damp(_camCurPos.x, _camTargetPos.x, 8.5, dt);
      const ny = winSnap ? _camTargetPos.y : damp(_camCurPos.y, _camTargetPos.y, 8.5, dt);
      const nz = winSnap ? _camTargetPos.z : damp(_camCurPos.z, _camTargetPos.z, 8.5, dt);
      const tx = winSnap ? _camLookAt.x : damp(_camCurTarget.x, _camLookAt.x, 14.0, dt);
      const ty = winSnap ? _camLookAt.y : damp(_camCurTarget.y, _camLookAt.y, 14.0, dt);
      const tz = winSnap ? _camLookAt.z : damp(_camCurTarget.z, _camLookAt.z, 14.0, dt);

      const finalGround = Math.max(groundHeightAt(nx, nz), terrainBedHeightAt(nx, nz));
      this.camera.setTarget(_camSetTarget.set(tx, ty, tz), false, true);
      this.camera.setPosition(_camSetPos.set(nx, Math.max(ny, finalGround + 0.95), nz));
      this.camera.inertialAlphaOffset = 0;
      this.camera.inertialBetaOffset = 0;
      this.camera.inertialRadiusOffset = 0;
      this.camera.fov = damp(this.camera.fov, (isPortrait ? 52 : 45) * DEG2RAD, 4.2, dt);
      this.camera.rotation.z = damp(this.camera.rotation.z, 0, 6.0, dt);
      this.prevCamCarPos.set(winX, winY, winZ);
      this.hasPrevCamCarPos = true;
      return;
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

      const preRaceView = this.racePhase !== 'racing';
      const slipOffset =
        preRaceView || Math.abs(speed) < 3.0
          ? 0
          : clamp(-slipAngleRad * 0.62, -0.48, 0.48) * (1 - lookBlend);
      const desiredFollowYaw = yaw + slipOffset;
      const yawDiff = Math.atan2(
        Math.sin(desiredFollowYaw - this.camFollowYaw),
        Math.cos(desiredFollowYaw - this.camFollowYaw),
      );
      this.camFollowYaw += yawDiff * (1 - Math.exp(-(preRaceView ? 12.0 : 6.8) * dt));
      this.cameraYawLag = Math.atan2(
        Math.sin(this.camFollowYaw - yaw),
        Math.cos(this.camFollowYaw - yaw),
      );
      const effectiveCamYaw = this.camFollowYaw + this.chaseOrbitYawSmooth;
      const sinCam = Math.sin(effectiveCamYaw);
      const cosCam = Math.cos(effectiveCamYaw);

      const targetLatOffset =
        preRaceView || Math.abs(speed) < 2.0
          ? 0
          : clamp(-latVel * 0.10, -1.15, 1.15) * (1 - lookBlend);
      this.camLatOffset = damp(this.camLatOffset, targetLatOffset, 6.8, dt);

      const maxAccelPull = 0.40;
      const targetAccelPull = preRaceView
        ? 0
        : clamp(smoothedLongAccel * 0.032, -0.18, maxAccelPull) * (1 - lookBlend);
      this.camAccelOffset = damp(this.camAccelOffset, targetAccelPull, 5.4, dt);

      const baseDist = 5.3 + this.controller.spec.cameraBaseDistOffset;
      const portraitSideBoost = isPortrait ? 1.15 * lookBlend : 0;
      const dist = Math.max(
        2.8,
        baseDist +
          clamp(this.camAccelOffset, -0.18, maxAccelPull) +
          this.chaseOrbitZoomSmooth +
          portraitSideBoost,
      );
      const baseVertAbovePivot = 1.82 - 0.68;
      const basePitch = Math.atan2(baseVertAbovePivot, baseDist);
      const orbitPitch = clamp(basePitch + this.chaseOrbitPitchSmooth, 0.02, 1.12);
      const sphereRadius = Math.hypot(dist, baseVertAbovePivot);
      const horizDist = isOrbiting ? Math.cos(orbitPitch) * sphereRadius : dist;
      const vertAbovePivot = isOrbiting ? Math.sin(orbitPitch) * sphereRadius : baseVertAbovePivot;

      const camX = pos.x - sinCam * horizDist + cosCam * this.camLatOffset;
      const camZ = pos.z - cosCam * horizDist - sinCam * this.camLatOffset;
      const behindGround = Math.max(groundHeightAt(camX, camZ), terrainBedHeightAt(camX, camZ));
      const slopeLift = Math.sin(slopePitchRad) * horizDist * (1 - lookBlend);
      const minGroundClearance = isOrbiting ? 0.72 : 1.28;
      const desiredCamY = Math.max(
        pos.y + 0.68 + vertAbovePivot + Math.max(-0.24, slopeLift * 0.72),
        behindGround + minGroundClearance,
      );

      const lookAhead = preRaceView ? 12.0 : 5.2 + Math.min(Math.abs(speed) * 0.03, 1.8);
      const lookYaw = preRaceView ? yaw : yaw + this.cameraYawLag * 0.52;
      const aheadX = pos.x + Math.sin(lookYaw) * lookAhead;
      const aheadZ = pos.z + Math.cos(lookYaw) * lookAhead;
      const aheadGround = Math.max(groundHeightAt(aheadX, aheadZ), terrainBedHeightAt(aheadX, aheadZ));
      const chaseLookY = preRaceView
        ? Math.max(pos.y + 1.35, aheadGround + 1.25)
        : Math.max(
            pos.y + 0.62 - Math.sin(slopePitchRad) * 0.85,
            aheadGround + 0.45,
          );
      const carCenterY = pos.y + 0.66;
      const finalLookX = aheadX + (pos.x - aheadX) * lookBlend;
      const finalLookY = chaseLookY + (carCenterY - chaseLookY) * lookBlend;
      const finalLookZ = aheadZ + (pos.z - aheadZ) * lookBlend;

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

      // High-frequency vertical micro-vibration (0.005 m) strictly on curbs (curbBlend > 0.2) or rev-limiter cut
      const curbBlend = this.controller.surfaceCurb;
      const curbVibMask =
        !preRaceView && curbBlend > 0.2 && Math.abs(speed) > 2.5
          ? clamp((curbBlend - 0.2) / 0.8, 0.35, 1.0)
          : 0;
      const rpmNow = telemetry?.rpm ?? this.controller.rpm;
      const effThrottle = Math.max(this.latestInput.throttle, this.latestInput.revBlip ? 1 : 0);
      const revLimiterActive = !preRaceView && rpmNow >= 6280 && effThrottle > 0.72;
      const trackVibStrength = Math.max(curbVibMask, revLimiterActive ? 1.0 : 0);
      let trackVibVert = 0;
      if (trackVibStrength > 0) {
        const vibFreq = revLimiterActive ? 92.0 : 68.0 + Math.min(Math.abs(speed), 65) * 0.9;
        this.camTrackVibPhase += dt * vibFreq;
        trackVibVert = Math.sin(this.camTrackVibPhase) * 0.005 * trackVibStrength;
      }

      const posDampRate = isOrbiting ? 22.0 : 11.5;
      const posYDampRate = isOrbiting ? 20.0 : 10.8;
      const targetDampRate = isOrbiting ? 24.0 : 14.0;
      const nx = teleportSnap ? _camTargetPos.x : damp(_camCurPos.x, _camTargetPos.x, posDampRate, dt);
      const ny = teleportSnap ? _camTargetPos.y : damp(_camCurPos.y, _camTargetPos.y, posYDampRate, dt);
      const nz = teleportSnap ? _camTargetPos.z : damp(_camCurPos.z, _camTargetPos.z, posDampRate, dt);
      const tx = teleportSnap ? _camLookAt.x : damp(_camCurTarget.x, _camLookAt.x, targetDampRate, dt);
      const ty = teleportSnap ? _camLookAt.y : damp(_camCurTarget.y, _camLookAt.y, targetDampRate, dt);
      const tz = teleportSnap ? _camLookAt.z : damp(_camCurTarget.z, _camLookAt.z, targetDampRate, dt);

      this.camera.setTarget(
        _camSetTarget.set(
          tx + cosCam * shakeLat * 0.4,
          ty + shakeVert * 0.5 + trackVibVert * 0.6,
          tz - sinCam * shakeLat * 0.4,
        ),
        false,
        true,
      );
      this.camera.setPosition(
        _camSetPos.set(nx + cosCam * shakeLat, ny + shakeVert + trackVibVert, nz - sinCam * shakeLat),
      );
      this.camera.inertialAlphaOffset = 0;
      this.camera.inertialBetaOffset = 0;
      this.camera.inertialRadiusOffset = 0;

      const maxCarSpeedMs =
        this.controller.spec.gearMaxSpeeds[this.controller.spec.gearMaxSpeeds.length - 1] ?? 64.5;
      const speedNorm = preRaceView ? 0 : clamp(Math.abs(speed) / maxCarSpeedMs, 0, 1);
      const targetNitroFov = !preRaceView && this.controller.nitroActive ? 0.08 : 0;
      this.camNitroFov = damp(
        this.camNitroFov,
        targetNitroFov,
        this.controller.nitroActive ? 8.5 : 4.2,
        dt,
      );
      const speedFov = 0.82 + (1.12 - 0.82) * Math.pow(speedNorm, 0.92);
      const rawTargetFov = clamp(speedFov + this.camNitroFov, 0.82, 1.18);
      const targetFov = rawTargetFov + (0.82 - rawTargetFov) * (lookBlend * 0.65);
      this.camera.fov = damp(this.camera.fov, targetFov, 5.5, dt);

      const steerNorm = clamp(
        (telemetry?.steerDeg ?? 0) / Math.max(1, this.controller.spec.maxSteerDeg),
        -1,
        1,
      );
      const speedRollFactor = preRaceView ? 0 : clamp(Math.abs(speed) / 8.0, 0, 1);
      const targetRollZ = steerNorm * 0.036 * speedRollFactor * (1 - lookBlend) + shakeRoll;
      this.camera.rotation.z = damp(this.camera.rotation.z, targetRollZ, 6.8, dt);
    } else if (this.cameraPreset === 'hood') {
      const aheadX = pos.x + sinY * 14.0;
      const aheadZ = pos.z + cosY * 14.0;
      const aheadGround = groundHeightAt(aheadX, aheadZ);
      _camTargetPos.set(
        pos.x + sinY * 0.15 + cosY * 0.34,
        pos.y + 1.24,
        pos.z + cosY * 0.15 - sinY * 0.34,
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

      const nx = teleportSnap ? _camTargetPos.x : damp(_camCurPos.x, _camTargetPos.x, 14.0, dt);
      const ny = teleportSnap ? _camTargetPos.y : damp(_camCurPos.y, _camTargetPos.y, 14.0, dt);
      const nz = teleportSnap ? _camTargetPos.z : damp(_camCurPos.z, _camTargetPos.z, 14.0, dt);
      const tx = teleportSnap ? _camLookAt.x : damp(_camCurTarget.x, _camLookAt.x, 14.0, dt);
      const ty = teleportSnap ? _camLookAt.y : damp(_camCurTarget.y, _camLookAt.y, 14.0, dt);
      const tz = teleportSnap ? _camLookAt.z : damp(_camCurTarget.z, _camLookAt.z, 14.0, dt);

      this.camera.setTarget(_camSetTarget.set(tx + cosY * hoodShakeLat * 0.4, ty + hoodShakeVert * 0.5, tz - sinY * hoodShakeLat * 0.4), false, true);
      this.camera.setPosition(_camSetPos.set(nx + cosY * hoodShakeLat, ny + hoodShakeVert, nz - sinY * hoodShakeLat));
      this.camera.inertialAlphaOffset = 0;
      this.camera.inertialBetaOffset = 0;
      this.camera.inertialRadiusOffset = 0;
      const hoodNitroTarget = this.racePhase === 'racing' && this.controller.nitroActive ? 0.08 : 0;
      this.camNitroFov = damp(
        this.camNitroFov,
        hoodNitroTarget,
        this.controller.nitroActive ? 8.5 : 4.2,
        dt,
      );
      const hoodFovDeg = isPortrait ? 60 : 53;
      this.camera.fov = damp(this.camera.fov, hoodFovDeg * DEG2RAD + this.camNitroFov, 6.0, dt);
      this.camera.rotation.z = damp(this.camera.rotation.z, hoodShakeRoll, 8.0, dt);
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
    const nearGantry = Math.abs(px) < 120 && pz > -160 && pz < 160;
    const intervalMs = nearGantry ? 50 : 450;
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
    this.startGantryLights.setChronoTimeMs(elapsedMs);
  }

  private isHighDensityScreen(): boolean {
    return this.isMobile || (window.devicePixelRatio || 1) > 1.05;
  }

  private getBaseHardwareScalingLevel(): number {
    if (this.isSoftwareGl || this.isHighDensityScreen()) return 1.2;
    return 1.0;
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
    const alpha = 1 - Math.exp(-3.5 * Math.min(rawDt, 0.05));
    this.drsAvgFrameMs += (frameMs - this.drsAvgFrameMs) * alpha;

    // Monitora queda abaixo de 60 FPS (> 18.0 ms) e reduz escala linear em apenas 10% a 15% (0.90 / 0.85),
    // reduzindo a carga de pixels em até ~28%-30% sem perda perceptível e restaurando quando estabilizar.
    if (this.drsAvgFrameMs > 18.0) {
      this.drsLowPerfSec += rawDt;
      this.drsHighPerfSec = 0;
    } else if (this.drsAvgFrameMs <= 17.0) {
      this.drsHighPerfSec += rawDt;
      this.drsLowPerfSec = 0;
    } else {
      this.drsLowPerfSec = Math.max(0, this.drsLowPerfSec - rawDt * 0.5);
      this.drsHighPerfSec = Math.max(0, this.drsHighPerfSec - rawDt * 0.5);
    }

    if (this.drsCooldownSec > 0) return;

    if (this.drsLowPerfSec >= 0.55 && this.drsRatio > 0.85) {
      const nextRatio = this.drsAvgFrameMs > 21.0 || this.drsRatio <= 0.91 ? 0.85 : 0.90;
      if (nextRatio < this.drsRatio - 0.005) {
        this.drsRatio = nextRatio;
        this.engine.setHardwareScalingLevel(this.getBaseHardwareScalingLevel() / this.drsRatio);
      }
      this.drsLowPerfSec = 0;
      this.drsHighPerfSec = 0;
      this.drsCooldownSec = 1.2;
    } else if (this.drsHighPerfSec >= 1.8 && this.drsRatio < 1.0) {
      const nextRatio = this.drsRatio < 0.89 ? 0.90 : 1.0;
      if (nextRatio > this.drsRatio + 0.005) {
        this.drsRatio = nextRatio;
        this.engine.setHardwareScalingLevel(this.getBaseHardwareScalingLevel() / this.drsRatio);
      }
      this.drsHighPerfSec = 0;
      this.drsLowPerfSec = 0;
      this.drsCooldownSec = 1.8;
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
    this.latestRealDt = rawClampedDt;
    // Relógio do jogo: 1 hora = 60 segundos reais (pausa apenas quando o jogo está pausado)
    this.timeOfDay = (this.timeOfDay + rawClampedDt / 60) % 24;
    this.applyDayNightCycle(false);
    if (this.raceFinished) {
      this.finishTimeScale = 1.0;
      this.finishElapsed += rawClampedDt;
    } else {
      this.finishTimeScale = 1.0;
    }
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
        if (this.countdownElapsed >= 4.25) {
          this.racePhase = 'racing';
          this.litRedLights = 0;
          this.greenFlashTimer = 2.4;
          this.raceStarted = true;
          this.raceStartMs = now;
          this.lapStartMs = now;
          this.soundEngine.playStartLightTone(true);
        }
      } else if (this.racePhase === 'racing' && this.greenFlashTimer > 0) {
        this.greenFlashTimer = Math.max(0, this.greenFlashTimer - dt);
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
        this.effectiveInputBuf.nitro = false;
        this.effectiveInputBuf.slipstreamDraft = 0;
        effectiveInput = this.effectiveInputBuf;
      } else if (this.raceFinished) {
        this.autopilotFlagsBuf.doorsOpen = this.flags.doorsOpen;
        this.autopilotFlagsBuf.headlightsOn = this.flags.headlightsOn;
        this.autopilotFlagsBuf.hazardsOn = this.flags.hazardsOn;
        this.autopilotFlagsBuf.transmissionMode = 'auto';
        this.autopilotFlagsBuf.driveMode = this.flags.driveMode;
        effectiveFlags = this.autopilotFlagsBuf;

        if (this.npcManager) {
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
          this.effectiveInputBuf.nitro = false;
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
            if (
              impact.kind === 'lamp' ||
              impact.kind === 'flag' ||
              impact.kind === 'chevron' ||
              impact.kind === 'distBoard'
            ) {
              this.soundEngine.playPoleCrash(impact.impactSpeedMs);
            } else {
              this.soundEngine.playStakeHit(impact.impactSpeedMs);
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

    this.npcManager?.updateShadowCasters(
      this.controller?.pos.x ?? 0,
      this.controller?.pos.z ?? 0,
      this.shadowGenerator,
    );
    this.physicsEngine?.setTimeStep(dt);
    this.scene.render();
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
    this.collisionSparks?.dispose();
    this.collisionSparks = null;
    this.skidMarkSystem?.dispose();
    this.skidMarkSystem = null;
    this.speedLinesSystem?.dispose();
    this.speedLinesSystem = null;
    for (const entry of this.wheelMotionBlurDiscs) {
      entry.mesh.dispose();
    }
    this.wheelMotionBlurDiscs.length = 0;
    this.wheelMotionBlurFrontMat?.dispose();
    this.wheelMotionBlurFrontMat = null;
    this.wheelMotionBlurRearMat?.dispose();
    this.wheelMotionBlurRearMat = null;
    this.wheelMotionBlurTex?.dispose();
    this.wheelMotionBlurTex = null;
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
