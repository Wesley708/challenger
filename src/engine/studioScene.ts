import '@babylonjs/loaders/glTF';
import {
  AbstractMesh,
  ArcRotateCamera,
  AssetContainer,
  Color3,
  Color4,
  DefaultRenderingPipeline,
  DirectionalLight,
  DynamicTexture,
  Engine,
  GlowLayer,
  HavokPlugin,
  HemisphericLight,
  ImageProcessingConfiguration,
  LoadAssetContainerAsync,
  Mesh,
  PointerEventTypes,
  Quaternion,
  Scene,
  ShaderMaterial,
  ShadowGenerator,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import havokWasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import {
  CAR_SPECS,
  CarControlFlags,
  CarInputState,
  type CarModelId,
  CarTelemetry,
  ChallengerMechanicsController,
  extractCarRig,
  type RacePhase,
} from './carMechanics';
import {
  type DestructibleVehicleCollider,
  DestructibleWorldManager,
} from './destructibleProps';
import { type ExhaustVehicleSource, VolumetricExhaustSmokeSystem } from './exhaustSmoke';
import {
  driveSurfaceHeightAt,
  getTrackProgressFromXZ,
  groundHeightAt,
  terrainBedHeightAt,
} from './mapLayout';
import { NpcRacerManager } from './npcRacers';
import { V8SoundEngine } from './soundEngine';
import { SpeedLinesSystem } from './speedLines';
import {
  aplicarEstiloLowPoly,
  buildDrivingWorld,
  createSunsetEnvironmentCube,
  criarSombraContato,
  type StartGantryLightsController,
} from './worldMap';

export type CameraPreset = 'chase' | 'hood' | 'studio' | 'engine' | 'suspension';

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
const _camSetPos = new Vector3();
const _camSetTarget = new Vector3();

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
  private canvas: HTMLCanvasElement;
  private engine: Engine;
  private scene: Scene;
  private camera: ArcRotateCamera;
  private pipeline: DefaultRenderingPipeline | null = null;
  private glowLayer: GlowLayer | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private keyLight!: DirectionalLight;
  private contactShadow!: Mesh;
  private waterTex: DynamicTexture | null = null;
  private waterBumpTex: DynamicTexture | null = null;
  private skyMat: ShaderMaterial | null = null;
  private hazeMats: ShaderMaterial[] = [];
  private elapsedSec = 0;

  private smokeSystem: VolumetricExhaustSmokeSystem | null = null;
  private speedLines: SpeedLinesSystem | null = null;
  private prevPlayerGear = 1;
  private playerHeatBurst = 0;

  private controller: ChallengerMechanicsController | null = null;
  private selectedCarId: CarModelId = 'challenger';
  private pendingCarId: CarModelId = 'challenger';
  private carContainers = new Map<CarModelId, AssetContainer>();
  private playerCastMeshes: AbstractMesh[] = [];
  private npcManager: NpcRacerManager | null = null;
  private destructibleWorld: DestructibleWorldManager | null = null;
  private startGantryLights: StartGantryLightsController | null = null;
  private prevPlayerX = 0;
  private prevPlayerZ = 0;
  private soundEngine = new V8SoundEngine();
  private audioDesired = true;
  private starterPlayedOnce = false;

  private cameraPreset: CameraPreset = 'chase';
  private cameraTransitionActive = false;
  private flags: CarControlFlags = {
    hoodOpen: false,
    doorsOpen: false,
    headlightsOn: true,
    xrayMode: false,
    hazardsOn: false,
    transmissionMode: 'auto',
    driveMode: 'normal',
  };
  private keys = new Set<string>();
  private virtualInput: Partial<CarInputState> = {};

  private frameId = 0;
  private lastTickMs = 0;
  private disposed = false;
  private lastTelemetryEmit = 0;
  private prevCarY = groundHeightAt(0, 0);
  private camFollowYaw = 0;
  private camPrevSpeed = 0;
  private camAccelOffset = 0;
  private camRollZ = 0;
  private lastCamVibY = 0;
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
  private totalRaceMs = 0;
  private playerCompletedLaps = 0;
  private playerPrevProgress = 0;
  private playerCheckpointMask = 0;
  private playerWpIdx = 0;
  private raceFinished = false;
  private raceFinishRecorded = false;
  private finalPosition = 1;
  private isVictory = false;

  constructor(container: HTMLElement, callbacks: StudioSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.innerWidth < 768;

    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.touchAction = 'none';
    this.canvas.style.outline = 'none';
    container.appendChild(this.canvas);

    this.engine = new Engine(this.canvas, !this.isSoftwareGl, {
      preserveDrawingBuffer: false,
      stencil: false,
      antialias: !this.isSoftwareGl,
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

    const dpr = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.25 : 1.5);
    this.engine.setHardwareScalingLevel(1 / dpr);
    this.engine.doNotHandleContextLost = false;

    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;
    this.scene.clearColor = new Color4(0.91, 0.61, 0.42, 1);

    // --- NEBLINA EXPONENCIAL (HORIZONTE DOURADO) ---
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = Color3.FromHexString('#e89b6b');
    this.scene.fogDensity = 0.0012;

    this.scene.environmentTexture = createSunsetEnvironmentCube(
      this.scene,
      this.isMobile || this.isSoftwareGl,
    );
    this.scene.environmentIntensity = 0.4;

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
      6.6,
      new Vector3(0, startY + 1.75, 14.5),
      this.scene,
    );
    this.camera.fov = 0.85;
    this.camera.minZ = 0.15;
    this.camera.maxZ = 3400;
    this.camera.lowerRadiusLimit = 2.0;
    this.camera.upperRadiusLimit = 65.0;
    this.camera.lowerBetaLimit = 0.15;
    this.camera.upperBetaLimit = Math.PI * 0.495;
    this.camera.panningSensibility = 0;
    this.camera.inertia = this.isSoftwareGl ? 0 : 0.85;
    this.camera.angularSensibilityX = 850;
    this.camera.angularSensibilityY = 850;
    this.camera.wheelPrecision = 20;
    this.camera.setPosition(new Vector3(0, startY + 1.65, -6.6));
    this.camera.setTarget(new Vector3(0, startY + 1.75, 14.5));
    this.camera.attachControl(this.canvas, true);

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

      const physicsPlugin = new HavokPlugin(true, hk);
      this.scene.enablePhysics(new Vector3(0, -9.81, 0), physicsPlugin);
      const physicsEngine = this.scene.getPhysicsEngine();
      if (physicsEngine) {
        physicsEngine.setTimeStep(1 / 60);
      }

      // --- 3. ILUMINAÇÃO GOLDEN HOUR DE PÔR DO SOL ---
      const hemi = new HemisphericLight('hemiLight', new Vector3(0, 1, 0), this.scene);
      hemi.diffuse = Color3.FromHexString('#8c6bb1');
      hemi.groundColor = Color3.FromHexString('#3a2d45');
      hemi.intensity = 0.95;

      this.keyLight = new DirectionalLight(
        'sunLight',
        new Vector3(-0.65, -0.26, 0.71).normalize(),
        this.scene,
      );
      this.keyLight.position = new Vector3(58.7, 23.5, -64.1);
      this.keyLight.diffuse = Color3.FromHexString('#ffaa55');
      this.keyLight.specular = Color3.FromHexString('#ffcc88');
      this.keyLight.intensity = 2.6;
      this.keyLight.autoUpdateExtends = false;
      this.keyLight.shadowOrthoScale = 0;
      this.keyLight.shadowMinZ = 2;
      this.keyLight.shadowMaxZ = 220;
      this.keyLight.orthoLeft = -52;
      this.keyLight.orthoRight = 52;
      this.keyLight.orthoTop = 46;
      this.keyLight.orthoBottom = -46;

      if (!this.isSoftwareGl) {
        const shadowMapSize = this.isMobile ? 1024 : 2048;
        this.shadowGenerator = new ShadowGenerator(shadowMapSize, this.keyLight);
        this.shadowGenerator.usePercentageCloserFiltering = true;
        this.shadowGenerator.filteringQuality = this.isMobile
          ? ShadowGenerator.QUALITY_LOW
          : ShadowGenerator.QUALITY_MEDIUM;
        this.shadowGenerator.bias = 0.0004;
        this.shadowGenerator.normalBias = 0.008;
        this.shadowGenerator.setDarkness(0.12);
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
      if (this.shadowGenerator) {
        for (const caster of world.shadowCasters) {
          this.shadowGenerator.addShadowCaster(caster, false);
        }
      }

      // --- 7. SOMBRA DE CONTATO NO CHÃO (BLOB SHADOW) ---
      this.contactShadow = criarSombraContato(this.scene, 2.3, 4.6);
      this.contactShadow.position.set(0, 0.02, 0);
      this.contactShadow.rotationQuaternion = Quaternion.Identity();

      // 5. Volumetric GLSL exhaust & drift smoke system (player + all 4 rivals)
      this.smokeSystem = new VolumetricExhaustSmokeSystem(
        this.scene,
        maxAniso,
        this.isMobile,
        this.isSoftwareGl,
      );

      // 5b. 3D Peripheral Speed Lines (> 110 km/h)
      this.speedLines = new SpeedLinesSystem(this.scene);

      // --- 5. GLOW LAYER (BRILHO DAS LANTERNAS E POSTES) ---
      if (!this.isSoftwareGl) {
        this.glowLayer = new GlowLayer('glow', this.scene, {
          mainTextureFixedSize: 256,
          blurKernelSize: 32,
        });
        this.glowLayer.intensity = 0.5;
        const skyDomeMesh = this.scene.getMeshByName('skyDome');
        if (skyDomeMesh instanceof Mesh) {
          this.glowLayer.addExcludedMesh(skyDomeMesh);
        }
        const cloudsMesh = this.scene.getMeshByName('lowPolySunsetClouds');
        if (cloudsMesh instanceof Mesh) {
          this.glowLayer.addExcludedMesh(cloudsMesh);
        }
        if (this.speedLines) {
          this.glowLayer.addExcludedMesh(this.speedLines.mesh);
        }
      }

      // 6. Post-processing MSAA, sharpen & FXAA on GPU desktop
      if (!this.isSoftwareGl && !this.isMobile) {
        this.pipeline = new DefaultRenderingPipeline('studioPipeline', true, this.scene, [this.camera]);
        this.pipeline.samples = 4;
        this.pipeline.fxaaEnabled = true;
        this.pipeline.bloomEnabled = false;
        this.pipeline.sharpenEnabled = true;
        this.pipeline.sharpen.edgeAmount = 0.22;
        this.pipeline.sharpen.colorAmount = 1.0;
      }

      // 7. Load 1970 Dodge Challenger R/T GLB once and instantiate Player + 4 NPCs
      const container = await LoadAssetContainerAsync(CAR_SPECS.challenger.glbPath, this.scene);
      if (this.disposed) {
        container.dispose();
        return;
      }
      this.carContainers.set('challenger', container);
      this.mountPlayerCar('challenger', container);
      this.npcManager = new NpcRacerManager(this.scene, container, this.shadowGenerator);

      const startProg = getTrackProgressFromXZ(0, 0);
      this.playerWpIdx = startProg.wpIdx;
      this.playerPrevProgress = startProg.progress;

      // Hook post-Havok sync inside Babylon's exact frame order (BEFORE draw & camera!)
      this.scene.onAfterPhysicsObservable.add(() => {
        this.onAfterPhysicsStep();
      });
      this.scene.onBeforeRenderObservable.add(() => {
        this.applyDynamicCameraEffects();
      });

      this.toggleAudio(true);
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

    const telemetry = this.controller.postPhysicsSync(dt, input, this.flags, this.isSoftwareGl);
    this.npcManager?.postPhysicsSync(dt);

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

      const playerSpec = this.controller.spec;
      const npcDots = this.npcManager.getTelemetryDots();
      const allRacers = [
        {
          name: playerSpec.standingsName,
          colorHex: playerSpec.standingsColor,
          isPlayer: true,
          position: 1,
          totalProgress: playerTotalProg,
        },
        ...npcDots.map((d) => ({
          name: d.name,
          colorHex: d.colorHex,
          isPlayer: false,
          position: 1,
          totalProgress: d.totalProgress,
        })),
      ];
      allRacers.sort((a, b) => b.totalProgress - a.totalProgress);
      allRacers.forEach((r, idx) => {
        r.position = idx + 1;
      });

      const livePos = allRacers.find((r) => r.isPlayer)?.position ?? 1;
      if (this.raceFinished && !this.raceFinishRecorded) {
        this.raceFinishRecorded = true;
        this.finalPosition = livePos;
        this.isVictory = livePos === 1;
        this.soundEngine.playLapChime(this.isVictory);
      }

      telemetry.lap = Math.min(this.totalLaps, this.playerCompletedLaps + 1);
      telemetry.totalLaps = this.totalLaps;
      telemetry.position = this.raceFinished ? this.finalPosition : livePos;
      telemetry.totalRacers = allRacers.length;
      telemetry.lapTimeMs = this.raceStarted && !this.raceFinished ? now - this.lapStartMs : 0;
      telemetry.bestLapMs = this.bestLapMs;
      telemetry.totalRaceMs = this.raceFinished
        ? this.totalRaceMs
        : this.raceStarted
          ? now - this.raceStartMs
          : 0;
      telemetry.racePhase = this.racePhase;
      telemetry.countdownLights = this.litRedLights;
      telemetry.raceStarted = this.raceStarted;
      telemetry.raceFinished = this.raceFinished;
      telemetry.isVictory = this.isVictory;
      telemetry.npcDots = npcDots;
      telemetry.standings = allRacers;
    } else {
      telemetry.racePhase = this.racePhase;
      telemetry.countdownLights = this.litRedLights;
    }

    this.latestTelemetry = telemetry;

    const absSpeed = Math.abs(this.controller.speed);
    const dynamicSlipSmoke =
      absSpeed > 4.5 && this.controller.slipRatio > 0.16
        ? clamp((this.controller.slipRatio - 0.14) / 0.72, 0, 1)
        : 0;
    const burnoutSmoke =
      input.throttle > 0.65 && input.brake > 0.5
        ? 0.78
        : input.handbrake && absSpeed > 5.0
          ? 0.85
          : 0;
    const driftSlipFactor = Math.max(dynamicSlipSmoke, burnoutSmoke);

    this.soundEngine.update(
      telemetry.rpm,
      Math.max(input.throttle, input.revBlip ? 1 : 0),
      Math.max(this.controller.slipRatio, burnoutSmoke),
      this.controller.speed,
      this.controller.surfaceCurb,
      this.controller.surfaceOffRoad,
      dt,
    );
    if (telemetry.impactSpeed > 0) {
      this.soundEngine.playImpact(telemetry.impactSpeed);
    }

    // Track upshift / rev-blip combustion burst & exhaust bark
    if (telemetry.gear > this.prevPlayerGear && input.throttle > 0.35) {
      this.playerHeatBurst = 1.0;
      this.soundEngine.playUpshiftBark();
    }
    this.prevPlayerGear = telemetry.gear;
    if (input.revBlip && telemetry.rpm > 3400) {
      this.playerHeatBurst = Math.max(this.playerHeatBurst, 0.85);
    }

    if (this.smokeSystem) {
      const exhaustSources: ExhaustVehicleSource[] = [
        {
          id: 'player',
          bodyShell: this.controller.rig.bodyShell,
          root: this.controller.rig.root,
          speed: this.controller.speed,
          rpmNorm: clamp((telemetry.rpm - 750) / 5750, 0.05, 1.0),
          throttle: Math.max(input.throttle, input.revBlip ? 0.92 : 0),
          driftFactor: driftSlipFactor,
          heatBurst: this.playerHeatBurst,
          isPlayer: true,
          exhaustTipOffsets: this.controller.spec.exhaustTips,
          rearTireOffsets: this.controller.spec.rearTireSmokeOffsets,
        },
      ];
      if (this.npcManager) {
        const npcSources = this.npcManager.getExhaustSources();
        for (let i = 0; i < npcSources.length; i++) {
          exhaustSources.push(npcSources[i]);
        }
      }
      this.smokeSystem.update(dt, this.camera, exhaustSources);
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

    // Directional sunLight & grounded blobShadow offset follow player car
    const { pos } = this.controller;
    if (this.contactShadow) {
      const groundDeltaY = driveSurfaceHeightAt(pos.x, pos.z).y - this.controller.rig.root.position.y;
      this.contactShadow.position.set(0, Math.max(0.02, groundDeltaY + 0.02), 0);
    }
    this.keyLight.position.set(pos.x + 58.7, pos.y + 23.5, pos.z - 64.1);

    this.updateCamera(dt, telemetry);

    if (now - this.lastTelemetryEmit > 60) {
      this.lastTelemetryEmit = now;
      this.callbacks.onTelemetry(telemetry);
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private onContextRestored = () => {
    this.callbacks.onContextLost(false);
  };

  private onResize = () => {
    if (this.disposed) return;
    this.engine.resize();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (!e.repeat && this.flags.transmissionMode === 'manual') {
      if (e.code === 'KeyE') {
        this.shiftUp();
      } else if (e.code === 'KeyQ') {
        this.shiftDown();
      }
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
  };

  private mountPlayerCar(carId: CarModelId, container: AssetContainer): ChallengerMechanicsController {
    const spec = CAR_SPECS[carId];
    const prefix = `player_${carId}_`;
    const playerEntries = container.instantiateModelsToScene(
      (name) => `${prefix}${name}`,
      true,
      { doNotInstantiate: true },
    );
    const playerRoot =
      (playerEntries.rootNodes[0] as TransformNode) ?? new TransformNode(`${prefix}root`, this.scene);
    const rig = extractCarRig(playerRoot, prefix);
    const ctrl = new ChallengerMechanicsController(rig, this.scene, this.isSoftwareGl, spec);
    this.controller = ctrl;
    this.selectedCarId = carId;

    const carMeshes = playerRoot.getChildMeshes(false);
    aplicarEstiloLowPoly(carMeshes, {
      isCarro: true,
      gerarSombra: true,
      receberSombra: true,
      shadowGenerator: this.shadowGenerator,
      preserveEmissive: true,
    });

    this.playerCastMeshes = [];
    for (const mesh of carMeshes) {
      const clean = mesh.name.startsWith(prefix) ? mesh.name.slice(prefix.length) : mesh.name;
      if (clean.includes('CreaseLines') || clean === 'blobShadow') continue;
      if (mesh instanceof Mesh && mesh.getTotalVertices() > 0) {
        mesh.convertToFlatShadedMesh();
      }
      if (this.shadowGenerator && !clean.includes('Glass')) {
        this.playerCastMeshes.push(mesh);
      }
    }

    if (this.contactShadow) {
      const [cw, ch] = spec.contactShadowSize;
      this.contactShadow.parent = playerRoot;
      this.contactShadow.position.set(0, 0.02, 0);
      if (this.contactShadow.rotationQuaternion) {
        this.contactShadow.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
      }
      this.contactShadow.scaling.set(cw / 2.3, 1, ch / 4.6);
    }
    return ctrl;
  }

  public async setPlayerCar(carId: CarModelId): Promise<void> {
    if (this.disposed || this.racePhase !== 'ready') return;
    this.pendingCarId = carId;
    if (this.selectedCarId === carId) return;

    const spec = CAR_SPECS[carId];
    let container = this.carContainers.get(carId);
    if (!container) {
      container = await LoadAssetContainerAsync(spec.glbPath, this.scene);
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
    if (this.contactShadow) {
      this.contactShadow.parent = null;
    }
    this.controller?.dispose();
    this.controller = null;

    const nextCtrl = this.mountPlayerCar(carId, container);
    nextCtrl.resetPosition();
    this.smokeSystem?.reset();
    this.prevPlayerGear = 1;
    this.playerHeatBurst = 0;
    this.prevPlayerX = 0;
    this.prevPlayerZ = 0;
    const startProg = getTrackProgressFromXZ(0, 0);
    this.playerWpIdx = startProg.wpIdx;
    this.playerPrevProgress = startProg.progress;
    this.cameraTransitionActive = true;
  }

  public setFlags(next: Partial<CarControlFlags>) {
    this.flags = { ...this.flags, ...next };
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
    this.cameraTransitionActive = true;
  }

  public toggleAudio(enable: boolean): boolean {
    this.audioDesired = enable;
    if (enable) {
      return this.soundEngine.start();
    }
    this.starterPlayedOnce = false;
    this.soundEngine.stop();
    return false;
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
    this.totalRaceMs = 0;
    this.playerCompletedLaps = 0;
    this.playerCheckpointMask = 0;
    this.raceFinished = false;
    this.raceFinishRecorded = false;
    this.finalPosition = 1;
    this.isVictory = false;
    this.startGantryLights?.setState('ready', 0, false, {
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
    const startProg = getTrackProgressFromXZ(0, 0);
    this.playerWpIdx = startProg.wpIdx;
    this.playerPrevProgress = startProg.progress;
    this.camFollowYaw = 0;
    this.camPrevSpeed = 0;
    this.camAccelOffset = 0;
    this.camRollZ = 0;
    this.lastCamVibY = 0;
    this.camera.rotation.z = 0;
    this.camera.upVector.copyFromFloats(0, 1, 0);
    this.cameraTransitionActive = true;
  }

  private readInput(): CarInputState {
    const throttleKey = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const brakeKey = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const leftKey = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const rightKey = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const spaceKey = this.keys.has('Space');
    const revKey = this.keys.has('KeyR');

    return {
      throttle: Math.max(throttleKey, this.virtualInput.throttle ?? 0),
      brake: Math.max(brakeKey, this.virtualInput.brake ?? 0),
      steerInput: clamp(leftKey - rightKey + (this.virtualInput.steerInput ?? 0), -1, 1),
      handbrake: spaceKey || Boolean(this.virtualInput.handbrake),
      revBlip: revKey || Boolean(this.virtualInput.revBlip),
    };
  }

  private updateCamera(dt: number, telemetry: CarTelemetry | null) {
    if (!this.controller) return;
    const { pos, yaw, speed, slopePitchRad, slipAngleRad } = this.controller;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const dyCar = pos.y - this.prevCarY;
    this.prevCarY = pos.y;

    const rw = this.engine.getRenderWidth();
    const rh = Math.max(1, this.engine.getRenderHeight());
    const aspect = rw / rh;
    const isPortrait = aspect < 1.0;
    const isCompactLandscape = aspect > 1.75 && this.canvas.clientHeight <= 560;

    _camCurPos.copyFrom(this.camera.position);
    _camCurPos.y -= this.lastCamVibY;
    const curTarget = this.camera.target;
    const curTargetY = curTarget.y - this.lastCamVibY * 0.5;

    if (this.cameraPreset === 'chase') {
      const preRaceView = this.racePhase !== 'racing';
      const slipOffset = preRaceView || speed < 3.0 ? 0 : clamp(-slipAngleRad * 0.70, -0.52, 0.52);
      const desiredFollowYaw = yaw + slipOffset;
      const yawDiff = Math.atan2(
        Math.sin(desiredFollowYaw - this.camFollowYaw),
        Math.cos(desiredFollowYaw - this.camFollowYaw),
      );
      this.camFollowYaw += yawDiff * (1 - Math.exp(-(preRaceView ? 12.0 : 7.6) * dt));
      const sinCam = Math.sin(this.camFollowYaw);
      const cosCam = Math.cos(this.camFollowYaw);

      const longAccel = (speed - this.camPrevSpeed) / Math.max(dt, 0.008);
      this.camPrevSpeed = speed;
      const targetAccelPull = preRaceView ? 0 : clamp(longAccel * 0.036, -0.34, 0.52);
      this.camAccelOffset = damp(this.camAccelOffset, targetAccelPull, 4.8, dt);

      const baseDist =
        (preRaceView
          ? isPortrait
            ? 7.2
            : isCompactLandscape
              ? 6.3
              : 6.6
          : isPortrait
            ? 5.55
            : isCompactLandscape
              ? 4.95
              : 5.10) + this.controller.spec.cameraBaseDistOffset;
      const dist = baseDist + Math.min(Math.abs(speed) * 0.028, 1.35) + this.camAccelOffset;
      const camX = pos.x - sinCam * dist;
      const camZ = pos.z - cosCam * dist;
      const behindGround = Math.max(groundHeightAt(camX, camZ), terrainBedHeightAt(camX, camZ));
      const slopeLift = Math.sin(slopePitchRad) * dist;
      const camHeightOffset = preRaceView
        ? isPortrait
          ? 1.72
          : 1.65
        : isCompactLandscape
          ? 1.72
          : 1.68;
      const desiredCamY = Math.max(
        pos.y + camHeightOffset + Math.max(-0.26, slopeLift * 0.72),
        behindGround + 1.28,
      );

      const lookAhead = preRaceView ? 14.5 : 4.6 + Math.min(Math.abs(speed) * 0.06, 2.8);
      const lookYaw = preRaceView ? yaw : yaw + slipOffset * 0.68;
      const aheadX = pos.x + Math.sin(lookYaw) * lookAhead;
      const aheadZ = pos.z + Math.cos(lookYaw) * lookAhead;
      const aheadGround = Math.max(groundHeightAt(aheadX, aheadZ), terrainBedHeightAt(aheadX, aheadZ));
      const lookY = preRaceView
        ? Math.max(pos.y + 1.75, aheadGround + 1.65)
        : Math.max(
            pos.y + 0.52 - Math.sin(slopePitchRad) * 0.85,
            aheadGround + 0.38,
          );

      _camTargetPos.set(camX, desiredCamY, camZ);
      _camLookAt.set(aheadX, lookY, aheadZ);

      const dxSnap = _camCurPos.x - _camTargetPos.x;
      const dySnap = _camCurPos.y - _camTargetPos.y;
      const dzSnap = _camCurPos.z - _camTargetPos.z;
      const teleportSnap = dxSnap * dxSnap + dySnap * dySnap + dzSnap * dzSnap > 324;

      const nx = teleportSnap ? _camTargetPos.x : damp(_camCurPos.x, _camTargetPos.x, 10.2, dt);
      const ny = teleportSnap ? _camTargetPos.y : damp(_camCurPos.y, _camTargetPos.y, 10.8, dt);
      const nz = teleportSnap ? _camTargetPos.z : damp(_camCurPos.z, _camTargetPos.z, 10.2, dt);
      const tx = teleportSnap ? _camLookAt.x : damp(curTarget.x, _camLookAt.x, 13.5, dt);
      const ty = teleportSnap ? _camLookAt.y : damp(curTargetY, _camLookAt.y, 13.5, dt);
      const tz = teleportSnap ? _camLookAt.z : damp(curTarget.z, _camLookAt.z, 13.5, dt);

      this.camera.setTarget(_camSetTarget.set(tx, ty, tz), false, true);
      this.camera.setPosition(_camSetPos.set(nx, ny, nz));
      this.camera.inertialAlphaOffset = 0;
      this.camera.inertialBetaOffset = 0;
      this.camera.inertialRadiusOffset = 0;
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

      const dxSnap = _camCurPos.x - _camTargetPos.x;
      const dySnap = _camCurPos.y - _camTargetPos.y;
      const dzSnap = _camCurPos.z - _camTargetPos.z;
      const teleportSnap = dxSnap * dxSnap + dySnap * dySnap + dzSnap * dzSnap > 324;

      const nx = teleportSnap ? _camTargetPos.x : damp(_camCurPos.x, _camTargetPos.x, 14.0, dt);
      const ny = teleportSnap ? _camTargetPos.y : damp(_camCurPos.y, _camTargetPos.y, 14.0, dt);
      const nz = teleportSnap ? _camTargetPos.z : damp(_camCurPos.z, _camTargetPos.z, 14.0, dt);
      const tx = teleportSnap ? _camLookAt.x : damp(curTarget.x, _camLookAt.x, 14.0, dt);
      const ty = teleportSnap ? _camLookAt.y : damp(curTargetY, _camLookAt.y, 14.0, dt);
      const tz = teleportSnap ? _camLookAt.z : damp(curTarget.z, _camLookAt.z, 14.0, dt);

      this.camera.setTarget(_camSetTarget.set(tx, ty, tz), false, true);
      this.camera.setPosition(_camSetPos.set(nx, ny, nz));
      this.camera.inertialAlphaOffset = 0;
      this.camera.inertialBetaOffset = 0;
      this.camera.inertialRadiusOffset = 0;
    } else if (this.cameraTransitionActive) {
      const dMul = isPortrait ? 1.28 : 1.0;
      if (this.cameraPreset === 'studio') {
        _camTargetPos.set(
          pos.x + (4.15 * cosY + 4.45 * sinY) * dMul,
          pos.y + 1.56 * (isPortrait ? 1.12 : 1.0),
          pos.z + (-4.15 * sinY + 4.45 * cosY) * dMul,
        );
        _camLookAt.set(pos.x, pos.y + 0.58, pos.z + 0.05);
      } else if (this.cameraPreset === 'engine') {
        const engZ = this.controller.rig.baseHeights.engineZ;
        _camTargetPos.set(
          pos.x + (1.45 * cosY + 2.75 * sinY) * dMul,
          pos.y + 1.55,
          pos.z + (-1.45 * sinY + 2.75 * cosY) * dMul,
        );
        _camLookAt.set(pos.x + engZ * sinY, pos.y + 0.65, pos.z + engZ * cosY);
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
      const tx = damp(curTarget.x, _camLookAt.x, 7.0, dt);
      const ty = damp(curTarget.y, _camLookAt.y, 7.0, dt);
      const tz = damp(curTarget.z, _camLookAt.z, 7.0, dt);

      this.camera.setTarget(_camSetTarget.set(tx, ty, tz), false, true);
      this.camera.setPosition(_camSetPos.set(nx, ny, nz));
      this.camera.fov = damp(this.camera.fov, (isPortrait ? 48 : 42) * DEG2RAD, 6.0, dt);
      if (Vector3.Distance(this.camera.position, _camTargetPos) < 0.06) {
        this.cameraTransitionActive = false;
      }
    } else if (Math.abs(speed) > 0.05 || Math.abs(dyCar) > 0.0005) {
      const dx = sinY * speed * dt;
      const dz = cosY * speed * dt;
      this.camera.target.x += dx;
      this.camera.target.y += dyCar;
      this.camera.target.z += dz;
    }

    // Hard terrain/road clearance guard
    const camGround = Math.max(
      groundHeightAt(this.camera.position.x, this.camera.position.z),
      terrainBedHeightAt(this.camera.position.x, this.camera.position.z),
    );
    const minCamClearance = this.cameraPreset === 'suspension' ? 0.38 : 0.85;
    if (this.camera.position.y < camGround + minCamClearance) {
      this.camera.setPosition(
        _camSetPos.set(this.camera.position.x, camGround + minCamClearance, this.camera.position.z),
      );
    }
  }

  private applyDynamicCameraEffects() {
    if (this.disposed || !this.controller) return;
    const dt = this.latestDt;
    const isDrivingCam = this.cameraPreset === 'chase' || this.cameraPreset === 'hood';

    if (isDrivingCam) {
      // 1. Interpolação suave de camera.fov de 0.85 (parado) até 1.20 (velocidade máxima)
      const absSpeed = Math.abs(this.controller.speed);
      const maxSpeed = this.controller.spec.gearMaxSpeeds[3];
      const speedNorm = clamp(absSpeed / Math.max(40, maxSpeed), 0, 1);
      const targetFov = 0.85 + (1.20 - 0.85) * Math.pow(speedNorm, 0.92);
      this.camera.fov = damp(this.camera.fov, targetFov, 5.5, dt);

      // 2. Leve inclinação lateral (camera.rotation.z + roll no upVector) proporcional ao esterço nas curvas
      const cornerFactor = clamp(absSpeed / 12.0, 0, 1);
      const targetRollZ = -this.controller.steer * cornerFactor * 0.048;
      this.camRollZ = damp(this.camRollZ, targetRollZ, 7.5, dt);
      this.camera.rotation.z = this.camRollZ;

      _camLookAt.copyFrom(this.camera.target).subtractInPlace(this.camera.position);
      const fwdLen = _camLookAt.length();
      if (fwdLen > 1e-4 && Math.abs(this.camRollZ) > 1e-5) {
        _camLookAt.scaleInPlace(1 / fwdLen);
        Vector3.CrossToRef(_camLookAt, Vector3.UpReadOnly, _camCurPos);
        const rLen = _camCurPos.length();
        if (rLen > 1e-4) {
          _camCurPos.scaleInPlace(1 / rLen);
          const s = Math.sin(this.camRollZ);
          const c = Math.cos(this.camRollZ);
          this.camera.upVector.copyFromFloats(_camCurPos.x * s, c, _camCurPos.z * s);
        }
      } else {
        this.camera.upVector.copyFromFloats(0, 1, 0);
      }

      // 3. Micro-vibração vertical (0.006) em alta rotação
      const rpm = this.latestTelemetry?.rpm ?? this.controller.rpm;
      const highRpmFactor = clamp((rpm - 3200) / 3300, 0, 1);
      const vibY =
        highRpmFactor > 0.02
          ? (Math.sin(this.elapsedSec * 58.0) * 0.65 + Math.sin(this.elapsedSec * 93.0) * 0.35) *
            0.006 *
            highRpmFactor
          : 0;
      if (vibY !== 0) {
        this.camera.target.y += vibY * 0.5;
        this.camera.setPosition(
          _camSetPos.set(
            this.camera.position.x,
            this.camera.position.y + vibY,
            this.camera.position.z,
          ),
        );
        this.lastCamVibY = vibY;
      } else {
        this.lastCamVibY = 0;
      }
    } else {
      this.camRollZ = damp(this.camRollZ, 0, 10.0, dt);
      this.camera.rotation.z = this.camRollZ;
      this.camera.upVector.copyFromFloats(0, 1, 0);
      this.lastCamVibY = 0;
    }

    if (this.speedLines) {
      const rw = this.engine.getRenderWidth();
      const rh = Math.max(1, this.engine.getRenderHeight());
      const speedKmh = Math.abs(this.controller.speed) * 3.6;
      this.speedLines.update(dt, this.camera, rw / rh, speedKmh, isDrivingCam);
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

  private stepSimulationAndRender() {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = this.lastTickMs > 0 ? (now - this.lastTickMs) / 1000 : 1 / 60;
    this.lastTickMs = now;
    const dt = Math.min(Math.max(rawDt, 1 / 120), 0.05);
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

      this.startGantryLights?.setState(
        this.racePhase,
        this.litRedLights,
        isRacing && this.greenFlashTimer > 0,
        {
          lapTimeMs: liveLapMs,
          totalRaceMs: liveTotalMs,
          bestLapMs: this.bestLapMs,
          lap: Math.min(this.totalLaps, this.playerCompletedLaps + 1),
          totalLaps: this.totalLaps,
          position: this.latestTelemetry?.position ?? 1,
          totalRacers: this.latestTelemetry?.totalRacers ?? 5,
          speedKmh: Math.round(Math.abs(this.controller.speed) * 3.6),
          raceFinished: this.raceFinished,
        },
      );

      // Hold the car on the starting grid until green light, while allowing V8 revving with throttle or R
      const effectiveInput: CarInputState =
        this.racePhase !== 'racing'
          ? {
              throttle: 0,
              brake: 0,
              steerInput: rawInput.steerInput,
              handbrake: true,
              revBlip: rawInput.revBlip || rawInput.throttle > 0.08,
            }
          : rawInput;
      this.latestInput = effectiveInput;

      const signedPlayerU =
        this.playerCompletedLaps === 0 && this.playerCheckpointMask === 0 && this.playerPrevProgress > 0.9
          ? this.playerPrevProgress - 1
          : this.playerPrevProgress;
      const playerTotalProg = this.playerCompletedLaps + signedPlayerU;

      this.controller.prePhysicsStep(dt, effectiveInput, this.flags);
      this.npcManager?.prePhysicsStep(
        dt,
        {
          x: this.controller.pos.x,
          z: this.controller.pos.z,
          speed: this.controller.speed,
        },
        this.racePhase === 'racing',
        playerTotalProg,
      );

      if (this.destructibleWorld) {
        const cmdVel = this.controller.getCommandedVelocity();
        const vehicles: DestructibleVehicleCollider[] = [
          {
            id: -1,
            x: this.controller.pos.x,
            z: this.controller.pos.z,
            prevX: this.prevPlayerX,
            prevZ: this.prevPlayerZ,
            yaw: this.controller.yaw,
            speed: this.controller.speed,
            vx: cmdVel.vx,
            vz: cmdVel.vz,
          },
          ...(this.npcManager?.getDestructibleColliders() ?? []),
        ];
        this.prevPlayerX = this.controller.pos.x;
        this.prevPlayerZ = this.controller.pos.z;

        this.destructibleWorld.step(dt, vehicles, (impact) => {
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
            );
          }
        });
      }
    }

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

    this.controller?.dispose();
    this.controller = null;
    for (const container of this.carContainers.values()) {
      container.dispose();
    }
    this.carContainers.clear();
    this.destructibleWorld?.dispose();
    this.smokeSystem?.dispose();
    this.speedLines?.dispose();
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
