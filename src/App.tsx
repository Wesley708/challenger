import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { FinishActions } from './components/menu/FinishActions';
import { GameMenu } from './components/menu/GameMenu';
import { PauseMenu } from './components/menu/PauseMenu';
import type { MenuPanel, NpcBindings, SettingsBindings } from './components/menu/types';
import { HudTopBar, RaceStatusCard, ShortcutHint } from './components/hud/HudShell';
import {
  ArcTachometerHud,
  ArrowSteeringControl,
  getInitialGyroPermission,
  type GyroPermissionResult,
  GyroSteeringControl,
  HurstShifterControl,
  MiniMapRadar,
  PedalsControl,
  RaceFinishBanner,
  RaceHudStrip,
  RaceStartBanner,
  requestGyroPermissionIfNeeded,
  SliderSteeringControl,
  SteeringWheelControl,
} from './components/DrivingControls';
import { HandlingTuningPanel } from './components/HandlingTuningPanel';
import { getFinishDebugScenario } from './components/hud/finishDebugScenarios';
import { NpcTuningPanel } from './components/NpcTuningPanel';
import {
  CAR_LIST,
  CAR_SPECS,
  type CarControlFlags,
  type CarHandlingTuning,
  type CarModelId,
  type CarTelemetry,
  DEFAULT_HANDLING_TUNING,
  type DriveMode,
  normalizeHandlingTuning,
  type SteeringControlMode,
  type TransmissionMode,
} from './engine/vehicles/carMechanics';
import {
  DEFAULT_NPC_TUNING,
  normalizeNpcTuning,
  type NpcTuningConfig,
} from './engine/race/npcRacers';
import { isNpcPresetActive, OFFICIAL_NPC_PRESETS } from './engine/race/npcPresets';
import { ChallengerStudioScene, type CameraPreset } from './engine/scene/studioScene';
import {
  type GraphicsQualityId,
  type ResolvedGraphicsQuality,
  isGraphicsQualityId,
} from './engine/scene/graphicsQuality';
import {
  CAR_PHYSICS_ENGINES,
  type CarPhysicsEngineId,
  DEFAULT_CAR_PHYSICS_ENGINE,
  DEFAULT_ENGINE_NATIVE_PARAMS,
  type EngineNativeParams,
  getNextCarPhysicsEngineId,
  isCarPhysicsEngineId,
  normalizeEngineNativeParams,
} from './engine/physics/vehiclePhysicsEngine';

const HANDLING_STORAGE_KEY = 'challenger_handling_tuning_v2';
const HANDLING_BY_ENGINE_STORAGE_KEY = 'challenger_handling_tuning_by_engine_v1';
const ENGINE_NATIVE_STORAGE_KEY = 'challenger_engine_native_params_v1';
const NPC_STORAGE_KEY = 'challenger_npc_tuning_v7';
const AUDIO_VOLUME_STORAGE_KEY = 'challenger_audio_volume';
const STEERING_MODE_STORAGE_KEY = 'challenger_steering_mode_v1';
const DRIVE_FLAGS_STORAGE_KEY = 'challenger_drive_flags_v1';
const GRAPHICS_QUALITY_STORAGE_KEY = 'challenger_graphics_quality_v1';
const PHYSICS_ENGINE_STORAGE_KEY = 'challenger_physics_engine_v1';

const CAMERA_ORDER: CameraPreset[] = ['chase', 'hood', 'studio', 'suspension', 'overview'];
const GRAPHICS_CYCLE_ORDER: GraphicsQualityId[] = ['auto', 'performance', 'balanced', 'high', 'ultra'];

function formatTimeOfDay(hour: number): { timeStr: string; isNight: boolean } {
  const h = ((hour % 24) + 24) % 24;
  const hr = Math.floor(h);
  const min = Math.round((h - hr) * 60);
  const hrStr = String(hr).padStart(2, '0');
  const minStr = String(min === 60 ? 0 : min).padStart(2, '0');
  const isNight = h < 6.0 || h >= 19.0;
  return { timeStr: `${hrStr}:${minStr}`, isNight };
}

const INITIAL_TELEMETRY: CarTelemetry = {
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
  position: 3,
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
  finishSummary: null,
  isFlipped: false,
  canRightCar: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ChallengerStudioScene | null>(null);

  const [loaded, setLoaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const [telemetry, setTelemetry] = useState<CarTelemetry>(INITIAL_TELEMETRY);
  // DEV/QA: cenário mock da tela de chegada via ?finishTest=... (sempre null em produção)
  const [finishDebug] = useState(() => getFinishDebugScenario());
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('chase');
  const [volume, setVolume] = useState<number>(() => {
    try {
      const raw =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(AUDIO_VOLUME_STORAGE_KEY)
          : null;
      if (raw !== null) {
        const parsed = Number.parseInt(raw, 10);
        if (Number.isFinite(parsed)) {
          return Math.max(0, Math.min(100, parsed));
        }
      }
    } catch {
      // Ignore storage restrictions
    }
    return 100;
  });
  const [selectedCarId, setSelectedCarId] = useState<CarModelId>('carro_rally');
  const [switchingCar, setSwitchingCar] = useState(false);
  const [carHudVisible, setCarHudVisible] = useState(false);
  const carHudTimerRef = useRef<number | null>(null);
  const selectedCarIdRef = useRef<CarModelId>(selectedCarId);
  selectedCarIdRef.current = selectedCarId;
  const [audioOn, setAudioOn] = useState<boolean>(() => volume > 0);
  const [volumeHudVisible, setVolumeHudVisible] = useState(false);
  const muteBtnRef = useRef<HTMLButtonElement | null>(null);
  const initialVolumeRef = useRef(volume);
  const lastNonZeroVolumeRef = useRef(volume > 0 ? volume : 100);
  const volumeRef = useRef(volume);
  const audioOnRef = useRef(audioOn);
  const volumeHudTimerRef = useRef<number | null>(null);
  volumeRef.current = volume;
  audioOnRef.current = audioOn;
  const [paused, setPaused] = useState(false);
  // Sistema de telas: menu principal (inicial) → corrida → pausa → chegada
  const [inMenu, setInMenu] = useState(true);
  const [menuPanel, setMenuPanel] = useState<MenuPanel>(() => {
    try {
      // Após aplicar um circuito o menu recarrega e reabre no painel 'circuits'
      return typeof window !== 'undefined' &&
        window.sessionStorage.getItem('challenger_menu_panel_after_reload') === 'circuits'
        ? 'circuits'
        : 'home';
    } catch {
      return 'home';
    }
  });
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem('challenger_menu_panel_after_reload') === 'circuits') {
        window.sessionStorage.removeItem('challenger_menu_panel_after_reload');
      }
    } catch {
      // ignore
    }
  }, []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFps, setShowFps] = useState(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('challenger_show_fps') === '1';
    } catch {
      return false;
    }
  });
  const [fps, setFps] = useState(60);
  const [handbrakeHeld, setHandbrakeHeld] = useState(false);
  const [compactHud, setCompactHud] = useState(() =>
    typeof window !== 'undefined'
      ? window.innerWidth < 768 || window.innerHeight <= 560
      : false,
  );

  const [flags, setFlags] = useState<CarControlFlags>(() => {
    let driveMode: DriveMode = 'normal';
    let transmissionMode: TransmissionMode = 'auto';
    try {
      const raw =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(DRIVE_FLAGS_STORAGE_KEY)
          : null;
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CarControlFlags>;
        if (parsed.driveMode === 'normal' || parsed.driveMode === 'sport' || parsed.driveMode === 'drift') {
          driveMode = parsed.driveMode;
        }
        if (parsed.transmissionMode === 'auto' || parsed.transmissionMode === 'manual') {
          transmissionMode = parsed.transmissionMode;
        }
      }
    } catch {
      // Ignore storage or parse errors
    }
    return {
      doorsOpen: false,
      headlightsOn: true,
      hazardsOn: false,
      transmissionMode,
      driveMode,
    };
  });
  const initialFlagsRef = useRef(flags);
  const [steeringMode, setSteeringMode] = useState<SteeringControlMode>(() => {
    try {
      const saved =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(STEERING_MODE_STORAGE_KEY)
          : null;
      if (saved === 'arrows' || saved === 'wheel' || saved === 'slider' || saved === 'gyro') {
        return saved;
      }
    } catch {
      // Ignore storage restrictions
    }
    return 'arrows';
  });
  const [gyroPermission, setGyroPermission] = useState<GyroPermissionResult>(() =>
    getInitialGyroPermission(),
  );
  const [tuningOpen, setTuningOpen] = useState(false);
  const [npcOpen, setNpcOpen] = useState(false);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [graphicsOpen, setGraphicsOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState(17.5);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQualityId>(() => {
    try {
      const saved =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(GRAPHICS_QUALITY_STORAGE_KEY)
          : null;
      if (isGraphicsQualityId(saved)) return saved;
    } catch {
      // Ignore storage restrictions
    }
    return 'auto';
  });
  const initialGraphicsQualityRef = useRef<GraphicsQualityId>(graphicsQuality);
  const [resolvedGraphicsQuality, setResolvedGraphicsQuality] =
    useState<ResolvedGraphicsQuality | null>(null);
  const [physicsEngine, setPhysicsEngine] = useState<CarPhysicsEngineId>(() => {
    try {
      const saved =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(PHYSICS_ENGINE_STORAGE_KEY)
          : null;
      if (isCarPhysicsEngineId(saved)) return saved;
    } catch {
      // Ignore storage restrictions
    }
    return DEFAULT_CAR_PHYSICS_ENGINE;
  });
  const initialPhysicsEngineRef = useRef<CarPhysicsEngineId>(physicsEngine);
  const [physicsHudVisible, setPhysicsHudVisible] = useState(false);
  const physicsHudTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (sceneRef.current) {
        setCurrentTime(sceneRef.current.getTimeOfDay());
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, []);
  const [handlingTuningByEngine, setHandlingTuningByEngine] = useState<
    Record<CarPhysicsEngineId, CarHandlingTuning>
  >(() => {
    const base = {} as Record<CarPhysicsEngineId, CarHandlingTuning>;
    for (const meta of CAR_PHYSICS_ENGINES) {
      base[meta.id] = { ...DEFAULT_HANDLING_TUNING };
    }
    try {
      if (typeof window !== 'undefined') {
        const savedMap = window.localStorage.getItem(HANDLING_BY_ENGINE_STORAGE_KEY);
        if (savedMap) {
          const parsed = JSON.parse(savedMap) as Partial<
            Record<CarPhysicsEngineId, Partial<CarHandlingTuning>>
          >;
          for (const meta of CAR_PHYSICS_ENGINES) {
            const entry = parsed[meta.id];
            if (entry && typeof entry === 'object') {
              base[meta.id] = normalizeHandlingTuning(entry);
            }
          }
          return base;
        }
        // Migrate legacy single-engine config into arcade mode
        const legacy = window.localStorage.getItem(HANDLING_STORAGE_KEY);
        if (legacy) {
          base.arcade = normalizeHandlingTuning(JSON.parse(legacy) as Partial<CarHandlingTuning>);
        }
      }
    } catch {
      // Ignore storage or parse errors
    }
    return base;
  });
  const handlingTuning = handlingTuningByEngine[physicsEngine];
  const handlingTuningByEngineRef = useRef(handlingTuningByEngine);
  handlingTuningByEngineRef.current = handlingTuningByEngine;
  const physicsEngineRef = useRef(physicsEngine);
  physicsEngineRef.current = physicsEngine;
  const initialTuningRef = useRef(handlingTuning);

  const [nativeParamsByEngine, setNativeParamsByEngine] = useState<
    Record<CarPhysicsEngineId, EngineNativeParams>
  >(() => {
    const base = {} as Record<CarPhysicsEngineId, EngineNativeParams>;
    for (const meta of CAR_PHYSICS_ENGINES) {
      base[meta.id] = { ...DEFAULT_ENGINE_NATIVE_PARAMS };
    }
    try {
      if (typeof window !== 'undefined') {
        const savedMap = window.localStorage.getItem(ENGINE_NATIVE_STORAGE_KEY);
        if (savedMap) {
          const parsed = JSON.parse(savedMap) as Partial<
            Record<CarPhysicsEngineId, Partial<EngineNativeParams>>
          >;
          for (const meta of CAR_PHYSICS_ENGINES) {
            const entry = parsed[meta.id];
            if (entry && typeof entry === 'object') {
              base[meta.id] = normalizeEngineNativeParams(entry);
            }
          }
        }
      }
    } catch {
      // Ignore storage or parse errors
    }
    return base;
  });
  const nativeParams = nativeParamsByEngine[physicsEngine];
  const nativeParamsByEngineRef = useRef(nativeParamsByEngine);
  nativeParamsByEngineRef.current = nativeParamsByEngine;
  const initialNativeParamsRef = useRef(nativeParams);

  const [npcTuning, setNpcTuning] = useState<NpcTuningConfig>(() => {
    try {
      const saved =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(NPC_STORAGE_KEY)
          : null;
      if (saved) {
        return normalizeNpcTuning(JSON.parse(saved) as Partial<NpcTuningConfig>);
      }
    } catch {
      // Ignore storage or parse errors
    }
    return normalizeNpcTuning(DEFAULT_NPC_TUNING);
  });
  const initialNpcTuningRef = useRef(npcTuning);

  const updateFlags = useCallback((patch: Partial<CarControlFlags>) => {
    setFlags((prev) => {
      const next = { ...prev, ...patch };
      sceneRef.current?.setFlags(next);
      try {
        window.localStorage.setItem(
          DRIVE_FLAGS_STORAGE_KEY,
          JSON.stringify({
            driveMode: next.driveMode,
            transmissionMode: next.transmissionMode,
          }),
        );
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const handleChangeSteeringMode = useCallback((mode: SteeringControlMode) => {
    setSteeringMode(mode);
    sceneRef.current?.setVirtualInput({ steerInput: 0 });
    try {
      window.localStorage.setItem(STEERING_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const handleRequestGyroPermission = useCallback(async () => {
    const res = await requestGyroPermissionIfNeeded();
    setGyroPermission(res);
  }, []);

  const cycleDriveMode = useCallback(() => {
    setFlags((prev) => {
      const order: DriveMode[] = ['normal', 'sport', 'drift'];
      const nextMode = order[(order.indexOf(prev.driveMode) + 1) % order.length];
      const next = { ...prev, driveMode: nextMode };
      sceneRef.current?.setFlags(next);
      try {
        window.localStorage.setItem(
          DRIVE_FLAGS_STORAGE_KEY,
          JSON.stringify({
            driveMode: next.driveMode,
            transmissionMode: next.transmissionMode,
          }),
        );
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const updateHandlingTuning = useCallback((patch: Partial<CarHandlingTuning>) => {
    const engineId = physicsEngineRef.current;
    setHandlingTuningByEngine((prev) => {
      const nextEngineTuning = normalizeHandlingTuning({ ...prev[engineId], ...patch });
      const nextMap = { ...prev, [engineId]: nextEngineTuning };
      sceneRef.current?.setHandlingTuning(nextEngineTuning);
      try {
        window.localStorage.setItem(HANDLING_BY_ENGINE_STORAGE_KEY, JSON.stringify(nextMap));
      } catch {
        // Ignore storage restrictions
      }
      return nextMap;
    });
  }, []);

  const resetHandlingTuning = useCallback(() => {
    const engineId = physicsEngineRef.current;
    const nextEngineTuning = { ...DEFAULT_HANDLING_TUNING };
    setHandlingTuningByEngine((prev) => {
      const nextMap = { ...prev, [engineId]: nextEngineTuning };
      try {
        window.localStorage.setItem(HANDLING_BY_ENGINE_STORAGE_KEY, JSON.stringify(nextMap));
      } catch {
        // Ignore storage restrictions
      }
      return nextMap;
    });
    sceneRef.current?.setHandlingTuning(nextEngineTuning);
  }, []);

  const updateNativeParams = useCallback((patch: Partial<EngineNativeParams>) => {
    const engineId = physicsEngineRef.current;
    setNativeParamsByEngine((prev) => {
      const nextEngineParams = normalizeEngineNativeParams({ ...prev[engineId], ...patch });
      const nextMap = { ...prev, [engineId]: nextEngineParams };
      sceneRef.current?.setEngineNativeParams(nextEngineParams);
      try {
        window.localStorage.setItem(ENGINE_NATIVE_STORAGE_KEY, JSON.stringify(nextMap));
      } catch {
        // Ignore storage restrictions
      }
      return nextMap;
    });
  }, []);

  const resetNativeParams = useCallback(() => {
    const engineId = physicsEngineRef.current;
    const nextEngineParams = { ...DEFAULT_ENGINE_NATIVE_PARAMS };
    setNativeParamsByEngine((prev) => {
      const nextMap = { ...prev, [engineId]: nextEngineParams };
      try {
        window.localStorage.setItem(ENGINE_NATIVE_STORAGE_KEY, JSON.stringify(nextMap));
      } catch {
        // Ignore storage restrictions
      }
      return nextMap;
    });
    sceneRef.current?.setEngineNativeParams(nextEngineParams);
  }, []);

  const updateNpcTuning = useCallback((patch: Partial<NpcTuningConfig>) => {
    setNpcTuning((prev) => {
      const next = normalizeNpcTuning({
        ...prev,
        ...patch,
        perNpc: patch.perNpc ? { ...prev.perNpc, ...patch.perNpc } : prev.perNpc,
      });
      sceneRef.current?.setNpcTuning(next);
      try {
        window.localStorage.setItem(NPC_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const resetNpcTuning = useCallback(() => {
    const next = normalizeNpcTuning(DEFAULT_NPC_TUNING);
    setNpcTuning(next);
    sceneRef.current?.setNpcTuning(next);
    try {
      window.localStorage.removeItem(NPC_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const handleRespawnNpcs = useCallback(() => {
    sceneRef.current?.respawnNpcs();
  }, []);

  const handleToggleTuning = useCallback(() => {
    setTuningOpen((prev) => !prev);
  }, []);

  const handleToggleNpc = useCallback(() => {
    setNpcOpen((prev) => !prev);
  }, []);

  const handleHorn = useCallback(() => {
    sceneRef.current?.playHorn();
  }, []);

  const cycleCamera = useCallback(() => {
    setCameraPreset((prev) => {
      const idx = CAMERA_ORDER.indexOf(prev);
      const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
      sceneRef.current?.setCameraPreset(next);
      return next;
    });
  }, []);

  const handleCycleCar = useCallback(async () => {
    const studio = sceneRef.current;
    if (!studio || switchingCar) return;
    const currentIdx = CAR_LIST.findIndex((c) => c.id === selectedCarIdRef.current);
    const nextSpec = CAR_LIST[(currentIdx + 1) % CAR_LIST.length];

    setSwitchingCar(true);
    setSelectedCarId(nextSpec.id);
    if (carHudTimerRef.current !== null) {
      window.clearTimeout(carHudTimerRef.current);
      carHudTimerRef.current = null;
    }
    setCarHudVisible(true);

    try {
      if (telemetry.racePhase !== 'ready' || telemetry.raceFinished) {
        setPaused(false);
        setHandbrakeHeld(false);
        studio.setVirtualInput({
          throttle: 0,
          brake: 0,
          steerInput: 0,
          handbrake: false,
        });
        studio.setPaused(false);
        studio.resetCar();
      }
      await studio.setPlayerCar(nextSpec.id);
    } finally {
      setSwitchingCar(false);
      carHudTimerRef.current = window.setTimeout(() => {
        setCarHudVisible(false);
        carHudTimerRef.current = null;
      }, 1800);
    }
  }, [switchingCar, telemetry.raceFinished, telemetry.racePhase]);

  const triggerVolumeHud = useCallback(() => {
    setVolumeHudVisible(true);
    if (volumeHudTimerRef.current !== null) {
      window.clearTimeout(volumeHudTimerRef.current);
    }
    volumeHudTimerRef.current = window.setTimeout(() => {
      setVolumeHudVisible(false);
      volumeHudTimerRef.current = null;
    }, 1400);
  }, []);

  const applyVolume = useCallback(
    (nextPct: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
      setVolume(clamped);
      if (clamped > 0) {
        lastNonZeroVolumeRef.current = clamped;
      }
      try {
        window.localStorage.setItem(AUDIO_VOLUME_STORAGE_KEY, String(clamped));
      } catch {
        // Ignore storage restrictions
      }
      sceneRef.current?.setAudioVolume(clamped);
      if (clamped === 0) {
        setAudioOn(false);
        sceneRef.current?.toggleAudio(false);
      } else {
        const started = sceneRef.current?.toggleAudio(true) ?? true;
        setAudioOn(started);
      }
      triggerVolumeHud();
    },
    [triggerVolumeHud],
  );

  const handleToggleAudio = useCallback(() => {
    const currentlyActive = audioOnRef.current && volumeRef.current > 0;
    if (currentlyActive) {
      if (volumeRef.current > 0) {
        lastNonZeroVolumeRef.current = volumeRef.current;
      }
      setAudioOn(false);
      sceneRef.current?.toggleAudio(false);
    } else {
      const restored = volumeRef.current > 0 ? volumeRef.current : lastNonZeroVolumeRef.current || 100;
      setVolume(restored);
      try {
        window.localStorage.setItem(AUDIO_VOLUME_STORAGE_KEY, String(restored));
      } catch {
        // Ignore storage restrictions
      }
      sceneRef.current?.setAudioVolume(restored);
      const started = sceneRef.current?.toggleAudio(true) ?? true;
      setAudioOn(started);
    }
    triggerVolumeHud();
  }, [triggerVolumeHud]);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      const rootEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      const activeEl = document.fullscreenElement || doc.webkitFullscreenElement;
      if (activeEl) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else if (rootEl.requestFullscreen) {
        await rootEl.requestFullscreen();
      } else if (rootEl.webkitRequestFullscreen) {
        await rootEl.webkitRequestFullscreen();
      }
    } catch {
      // Ignore if fullscreen is blocked by browser or iframe policy
    }
  }, []);

  const handleToggleFps = useCallback(() => {
    setShowFps((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('challenger_show_fps', next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const handleChangeGraphicsQuality = useCallback((next: GraphicsQualityId) => {
    setGraphicsQuality(next);
    try {
      window.localStorage.setItem(GRAPHICS_QUALITY_STORAGE_KEY, next);
    } catch {
      // Ignore storage restrictions
    }
    sceneRef.current?.setGraphicsQuality(next);
    setResolvedGraphicsQuality(sceneRef.current?.getResolvedGraphicsQuality() ?? null);
  }, []);

  const cycleGraphicsQuality = useCallback(() => {
    setGraphicsQuality((prev) => {
      const next = GRAPHICS_CYCLE_ORDER[(GRAPHICS_CYCLE_ORDER.indexOf(prev) + 1) % GRAPHICS_CYCLE_ORDER.length];
      try {
        window.localStorage.setItem(GRAPHICS_QUALITY_STORAGE_KEY, next);
      } catch {
        // Ignore storage restrictions
      }
      sceneRef.current?.setGraphicsQuality(next);
      setResolvedGraphicsQuality(sceneRef.current?.getResolvedGraphicsQuality() ?? null);
      return next;
    });
  }, []);

  const handleRecoverToTrack = useCallback(() => {
    sceneRef.current?.recoverToTrack();
  }, []);

  const handleRightCar = useCallback(() => {
    sceneRef.current?.rightCar();
  }, []);

  // Stable callbacks for the (memoized) top bar & overlays so the 20 Hz telemetry stream does not
  // re-render the entire chrome on every tick.
  const handleToggleTimePicker = useCallback(() => {
    setTimePickerOpen((prev) => !prev);
    setGraphicsOpen(false);
  }, []);

  const handleSetTime = useCallback((hour: number) => {
    setCurrentTime(hour);
    sceneRef.current?.setTimeOfDay(hour);
  }, []);

  const handleAdjustTime = useCallback((delta: number) => {
    sceneRef.current?.adjustTimeOfDay(delta);
    setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
  }, []);

  const handleCycleCarClick = useCallback(() => {
    void handleCycleCar();
  }, [handleCycleCar]);

  const handleToggleFullscreenClick = useCallback(() => {
    void handleToggleFullscreen();
  }, [handleToggleFullscreen]);

  const handleToggleGraphics = useCallback(() => {
    setGraphicsOpen((prev) => !prev);
    setTimePickerOpen(false);
  }, []);

  const handleChangeDriveMode = useCallback(
    (driveMode: DriveMode) => updateFlags({ driveMode }),
    [updateFlags],
  );

  const handleChangeTransmissionMode = useCallback(
    (transmissionMode: TransmissionMode) => updateFlags({ transmissionMode }),
    [updateFlags],
  );

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      if (next) {
        setGraphicsOpen(false);
        setTimePickerOpen(false);
        setHandbrakeHeld(false);
        sceneRef.current?.setVirtualInput({
          throttle: 0,
          brake: 0,
          steerInput: 0,
          handbrake: false,
        });
      }
      sceneRef.current?.setPaused(next);
      return next;
    });
  }, []);

  const handleRestartRace = useCallback(() => {
    setPaused(false);
    setHandbrakeHeld(false);
    sceneRef.current?.setVirtualInput({
      throttle: 0,
      brake: 0,
      steerInput: 0,
      handbrake: false,
    });
    sceneRef.current?.setPaused(false);
    sceneRef.current?.resetCar();
  }, []);

  const handleStartRace = useCallback(() => {
    sceneRef.current?.startRaceCountdown();
  }, []);

  // NOVO (HUD/MENU): JOGAR no menu → grade de largada (fluxo atual de INICIAR LARGADA)
  const handlePlayFromMenu = useCallback(() => {
    setMenuPanel('home');
    setInMenu(false);
    setPaused(false);
    setHandbrakeHeld(false);
    sceneRef.current?.setVirtualInput({
      throttle: 0,
      brake: 0,
      steerInput: 0,
      handbrake: false,
    });
    sceneRef.current?.setPaused(false);
    sceneRef.current?.resetCar();
    sceneRef.current?.setCameraPreset(cameraPreset);
  }, [cameraPreset]);

  const handleExitToMenu = useCallback((panel: MenuPanel = 'home') => {
    setInMenu(true);
    setMenuPanel(panel);
    setPaused(false);
    setTuningOpen(false);
    setNpcOpen(false);
    setGraphicsOpen(false);
    setTimePickerOpen(false);
    setHandbrakeHeld(false);
    sceneRef.current?.setVirtualInput({
      throttle: 0,
      brake: 0,
      steerInput: 0,
      handbrake: false,
    });
    sceneRef.current?.setPaused(false);
    sceneRef.current?.resetCar();
    sceneRef.current?.setCameraPreset('studio');
  }, []);

  const handleSelectCar = useCallback(
    async (carId: CarModelId) => {
      const studio = sceneRef.current;
      if (!studio || switchingCar || carId === selectedCarIdRef.current) return;
      setSwitchingCar(true);
      setSelectedCarId(carId);
      try {
        if (telemetry.racePhase !== 'ready' || telemetry.raceFinished) {
          setPaused(false);
          setHandbrakeHeld(false);
          studio.setVirtualInput({
            throttle: 0,
            brake: 0,
            steerInput: 0,
            handbrake: false,
          });
          studio.setPaused(false);
          studio.resetCar();
        }
        await studio.setPlayerCar(carId);
      } finally {
        setSwitchingCar(false);
      }
    },
    [switchingCar, telemetry.raceFinished, telemetry.racePhase],
  );

  const handleSteerChange = useCallback((steerInput: number) => {
    sceneRef.current?.setVirtualInput({ steerInput });
  }, []);

  const handleThrottleChange = useCallback((throttle: number) => {
    sceneRef.current?.setVirtualInput({ throttle });
  }, []);

  const handleBrakeChange = useCallback((brake: number) => {
    sceneRef.current?.setVirtualInput({ brake });
  }, []);

  const handleHandbrakeChange = useCallback((handbrake: boolean) => {
    setHandbrakeHeld(handbrake);
    sceneRef.current?.setVirtualInput({ handbrake });
  }, []);

  // While the main menu covers the game the 20 Hz telemetry stream must not re-render the app
  // (the racing HUD is unmounted there and the menu does not consume telemetry).
  const inMenuRef = useRef(inMenu);
  inMenuRef.current = inMenu;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const studio = new ChallengerStudioScene(
      container,
      {
        onLoaded: () => setLoaded(true),
        onError: (msg) => setErrorMsg(msg),
        onTelemetry: (t) => {
          if (!inMenuRef.current) setTelemetry(t);
        },
        onContextLost: (lost) => setContextLost(lost),
      },
      { graphicsQuality: initialGraphicsQualityRef.current },
    );

    studio.setFlags(initialFlagsRef.current);
    studio.setHandlingTuning(initialTuningRef.current);
    studio.setEngineNativeParams(initialNativeParamsRef.current);
    studio.setPhysicsEngine(initialPhysicsEngineRef.current);
    studio.setNpcTuning(initialNpcTuningRef.current);
    studio.setAudioVolume(initialVolumeRef.current);
    if (initialVolumeRef.current === 0) {
      studio.toggleAudio(false);
    }
    sceneRef.current = studio;
    setResolvedGraphicsQuality(studio.getResolvedGraphicsQuality());

    return () => {
      if (volumeHudTimerRef.current !== null) {
        window.clearTimeout(volumeHudTimerRef.current);
      }
      if (physicsHudTimerRef.current !== null) {
        window.clearTimeout(physicsHudTimerRef.current);
      }
      if (carHudTimerRef.current !== null) {
        window.clearTimeout(carHudTimerRef.current);
      }
      studio.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const btn = muteBtnRef.current;
    if (!btn) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY === 0) return;
      const step = e.deltaY < 0 ? 5 : -5;
      const effectiveCurrent = audioOnRef.current ? volumeRef.current : 0;
      applyVolume(effectiveCurrent + step);
    };
    btn.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      btn.removeEventListener('wheel', onWheel);
    };
  }, [loaded, applyVolume, inMenu]);

  useEffect(() => {
    if (!loaded) return;
    if (inMenu) {
      sceneRef.current?.setCameraPreset('studio');
    }
  }, [loaded, inMenu]);

  useEffect(() => {
    const onResize = () => {
      const next = window.innerWidth < 768 || window.innerHeight <= 560;
      setCompactHud((prev) => (prev === next ? prev : next));
    };
    const onFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    onFullscreenChange();
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!loaded || !audioOn || paused) return;
    const unlock = () => {
      sceneRef.current?.unlockAudioIfWanted();
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
  }, [loaded, audioOn, paused]);

  useEffect(() => {
    if (!loaded || !showFps) return;
    const sample = () => {
      const nextFps = sceneRef.current?.getFps();
      if (typeof nextFps === 'number' && Number.isFinite(nextFps) && nextFps > 0) {
        setFps(nextFps);
      }
    };
    sample();
    const timer = window.setInterval(sample, 250);
    return () => window.clearInterval(timer);
  }, [loaded, showFps]);

  useEffect(() => {
    if (!loaded) return;
    const w = window as unknown as {
      __challenger?: {
        getStats: () => unknown;
        setGraphicsQuality: (id: GraphicsQualityId) => void;
        recoverToTrack: () => boolean;
        setTimeOfDay: (hour: number) => void;
        getTimeOfDay: () => number;
        triggerVictoryCelebration?: () => void;
        clearVictoryCelebration?: () => void;
        advanceVictoryConfetti?: (seconds: number) => void;
        forcePlayerFinish?: () => boolean;
        getFinishDebugState?: () => unknown;
      };
    };
    w.__challenger = {
      getStats: () => sceneRef.current?.getRenderStats() ?? null,
      setGraphicsQuality: (id: GraphicsQualityId) => sceneRef.current?.setGraphicsQuality(id),
      recoverToTrack: () => sceneRef.current?.recoverToTrack() ?? false,
      setTimeOfDay: (hour: number) => sceneRef.current?.setTimeOfDay(hour),
      getTimeOfDay: () => sceneRef.current?.getTimeOfDay() ?? 0,
      ...(import.meta.env.DEV
        ? {
            triggerVictoryCelebration: () => sceneRef.current?.debugTriggerVictoryCelebration(),
            clearVictoryCelebration: () => sceneRef.current?.debugClearVictoryCelebration(),
            advanceVictoryConfetti: (sec: number) =>
              sceneRef.current?.debugAdvanceVictoryConfetti(sec),
            forcePlayerFinish: () => sceneRef.current?.debugForcePlayerFinish() ?? false,
            getFinishDebugState: () => sceneRef.current?.getFinishDebugState() ?? null,
          }
        : {}),
    };
    return () => {
      delete w.__challenger;
    };
  }, [loaded]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const isTextInput =
        (e.target instanceof HTMLInputElement && e.target.type !== 'range') ||
        e.target instanceof HTMLTextAreaElement;
      if (isTextInput) return;

      if (inMenu) {
        if (e.code === 'Escape') {
          if (tuningOpen || npcOpen) {
            setTuningOpen(false);
            setNpcOpen(false);
          } else if (menuPanel !== 'home') {
            setMenuPanel('home');
          }
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          return;
        }
        if (e.code === 'Enter') {
          const ae = document.activeElement;
          if (
            ae instanceof HTMLElement &&
            ['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)
          ) {
            return;
          }
          e.preventDefault();
          handlePlayFromMenu();
        }
        return;
      }

      if (e.code === 'KeyE' && loaded) {
        e.preventDefault();
        sceneRef.current?.adjustTimeOfDay(1);
        setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
      } else if (e.code === 'KeyQ' && loaded) {
        e.preventDefault();
        sceneRef.current?.adjustTimeOfDay(-1);
        setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
      } else if (e.code === 'Escape' && loaded) {
        if (graphicsOpen || timePickerOpen) {
          setGraphicsOpen(false);
          setTimePickerOpen(false);
        } else if (tuningOpen || npcOpen) {
          setTuningOpen(false);
          setNpcOpen(false);
        } else {
          handleTogglePause();
        }
      } else if (e.code === 'KeyG' && loaded) {
        e.preventDefault();
        cycleGraphicsQuality();
      } else if (e.code === 'KeyU' && loaded) {
        e.preventDefault();
        handleRecoverToTrack();
      } else if (
        e.code === 'KeyX' &&
        loaded &&
        !paused &&
        telemetry.racePhase === 'racing' &&
        telemetry.canRightCar
      ) {
        e.preventDefault();
        handleRightCar();
      } else if (e.code === 'Enter' && loaded && !paused) {
        if (telemetry.raceFinished) {
          handleRestartRace();
        } else if (telemetry.racePhase === 'ready') {
          handleStartRace();
        }
      } else if (e.code === 'KeyC') {
        cycleCamera();
      } else if (e.code === 'KeyM' && loaded) {
        cycleDriveMode();
      } else if (e.code === 'KeyL') {
        updateFlags({ headlightsOn: !flags.headlightsOn });
      } else if (e.code === 'KeyB') {
        handleHorn();
      } else if (e.code === 'Space') {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    cycleCamera,
    cycleDriveMode,
    cycleGraphicsQuality,
    flags.headlightsOn,
    graphicsOpen,
    timePickerOpen,
    handleHorn,
    handleRecoverToTrack,
    handleRightCar,
    handleRestartRace,
    handleStartRace,
    handleTogglePause,
    inMenu,
    menuPanel,
    handlePlayFromMenu,
    loaded,
    npcOpen,
    paused,
    telemetry.canRightCar,
    telemetry.raceFinished,
    telemetry.racePhase,
    tuningOpen,
    updateFlags,
  ]);

  const handleCyclePhysicsEngine = useCallback(() => {
    const next = getNextCarPhysicsEngineId(physicsEngineRef.current);
    physicsEngineRef.current = next;
    setPhysicsEngine(next);
    sceneRef.current?.setPhysicsEngine(next);
    sceneRef.current?.setHandlingTuning(handlingTuningByEngineRef.current[next]);
    sceneRef.current?.setEngineNativeParams(nativeParamsByEngineRef.current[next]);
    try {
      window.localStorage.setItem(PHYSICS_ENGINE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
    setPhysicsHudVisible(true);
    if (physicsHudTimerRef.current !== null) {
      window.clearTimeout(physicsHudTimerRef.current);
    }
    physicsHudTimerRef.current = window.setTimeout(() => {
      setPhysicsHudVisible(false);
      physicsHudTimerRef.current = null;
    }, 2200);
  }, []);

  const handleOpenPhysicsTuning = useCallback(() => {
    setTuningOpen(true);
  }, []);

  const activeNpcPresetLabel =
    OFFICIAL_NPC_PRESETS.find((preset) => isNpcPresetActive(preset, npcTuning))?.name.split(' (')[0] ??
    'Personalizado';

  const settingsBindings: SettingsBindings = {
    graphicsQuality,
    resolvedGraphicsQuality,
    onChangeGraphicsQuality: handleChangeGraphicsQuality,
    volume,
    audioOn,
    onChangeVolume: applyVolume,
    onToggleAudio: handleToggleAudio,
    showFps,
    onToggleFps: handleToggleFps,
    currentTime,
    formatTimeOfDay,
    onSetTime: handleSetTime,
    onAdjustTime: handleAdjustTime,
    cameraPreset,
    onCycleCamera: cycleCamera,
    driveMode: flags.driveMode,
    transmissionMode: flags.transmissionMode,
    steeringMode,
    onChangeDriveMode: handleChangeDriveMode,
    onChangeTransmissionMode: handleChangeTransmissionMode,
    onChangeSteeringMode: handleChangeSteeringMode,
    isFullscreen,
    onToggleFullscreen: handleToggleFullscreenClick,
    onOpenHandlingPanel: () => setTuningOpen(true),
  };

  const npcBindings: NpcBindings = {
    tuning: npcTuning,
    onApplyPreset: updateNpcTuning,
    onReset: resetNpcTuning,
    onRespawn: handleRespawnNpcs,
    onOpenPanel: () => setNpcOpen(true),
  };

  return (
    <div className="relative w-full h-full bg-[#0d0f13] overflow-hidden select-none">
      {/* Dedicated 3D WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Initial Loading Overlay */}
      {!loaded && !errorMsg && (
        <div className="ch-ui ch-loading">
          <div className="ch-loading-title">CHALLENGER</div>
          <div className="ch-loading-bar" aria-hidden="true">
            <span />
          </div>
          <p className="ch-loading-text">Carregando circuito 3D, física V8 e rivais…</p>
        </div>
      )}

      {/* Model Load Error Fallback */}
      {errorMsg && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-[#10131d] px-6 text-center">
          <div className="font-display text-lg font-bold text-red-400">Erro ao iniciar pista 3D</div>
          <p className="max-w-sm text-sm text-zinc-300">{errorMsg}</p>
        </div>
      )}

      {/* Top-Left HUD: status da corrida + minimapa (design system ch-*) */}
      {loaded && !inMenu && telemetry.racePhase === 'racing' && (
        <div
          className={`pointer-events-none fixed top-0 left-0 z-10 flex flex-col items-start gap-2 ${
            compactHud ? 'p-3' : 'p-4'
          }`}
        >
          <RaceStatusCard
            position={telemetry.position}
            totalRacers={telemetry.totalRacers}
            lap={telemetry.lap}
            totalLaps={telemetry.totalLaps}
            lapTimeMs={telemetry.lapTimeMs}
            bestLapMs={telemetry.bestLapMs}
            difficultyLabel={activeNpcPresetLabel}
            compact={compactHud}
          />
          <div className="ch-ui ch-minimap-wrap">
            <MiniMapRadar
              posX={telemetry.posX}
              posZ={telemetry.posZ}
              yawRad={telemetry.yawRad}
              npcDots={telemetry.npcDots}
              playerColor={CAR_SPECS[selectedCarId].standingsColor}
              compact={compactHud}
            />
          </div>
        </div>
      )}

      {/* Top-Right HUD: barra de ações limpa + chip MENU */}
      {loaded && !inMenu && (
        <HudTopBar
          compactHud={compactHud}
          currentTime={currentTime}
          formatTimeOfDay={formatTimeOfDay}
          onSetTime={handleSetTime}
          onAdjustTime={handleAdjustTime}
          graphicsQuality={graphicsQuality}
          resolvedGraphicsQuality={resolvedGraphicsQuality}
          onChangeGraphicsQuality={handleChangeGraphicsQuality}
          physicsEngine={physicsEngine}
          physicsHudVisible={physicsHudVisible}
          onCyclePhysicsEngine={handleCyclePhysicsEngine}
          onOpenPhysicsTuning={handleOpenPhysicsTuning}
          selectedCarId={selectedCarId}
          switchingCar={switchingCar}
          carHudVisible={carHudVisible}
          onCycleCar={handleCycleCarClick}
          onCycleCamera={cycleCamera}
          audioOn={audioOn}
          volume={volume}
          volumeHudVisible={volumeHudVisible}
          onToggleAudio={handleToggleAudio}
          muteBtnRef={muteBtnRef}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreenClick}
          showFps={showFps}
          fps={fps}
          onOpenPause={handleTogglePause}
        />
      )}

      {/* Center Stylized Translucent Floating Start / Finish Banners */}
      {loaded && !inMenu && !paused && !telemetry.raceFinished && !finishDebug && (
        <RaceStartBanner
          racePhase={telemetry.racePhase}
          countdownLights={telemetry.countdownLights}
          totalRaceMs={
            telemetry.racePhase === 'racing' && telemetry.totalRaceMs >= 2100
              ? 3000
              : telemetry.totalRaceMs
          }
          onStartRace={handleStartRace}
          compact={compactHud}
        />
      )}

      {loaded && !inMenu && !paused && (telemetry.raceFinished || finishDebug) && (
        <RaceFinishBanner
          isVictory={finishDebug ? finishDebug.isVictory : telemetry.isVictory}
          position={finishDebug ? finishDebug.position : telemetry.position}
          totalRaceMs={finishDebug ? finishDebug.totalRaceMs : telemetry.totalRaceMs}
          bestLapMs={finishDebug ? finishDebug.bestLapMs : telemetry.bestLapMs}
          standings={finishDebug ? finishDebug.standings : telemetry.standings}
          finishSummary={finishDebug ? finishDebug.finishSummary : telemetry.finishSummary ?? null}
          onRestart={handleRestartRace}
          compact={compactHud}
          vehicleName={CAR_SPECS[selectedCarId].name}
        />
      )}

      {/* Quick Right-Car Button (Rapier rollover / side-stuck recovery) */}
      {loaded &&
        !inMenu &&
        !paused &&
        !telemetry.raceFinished &&
        telemetry.racePhase === 'racing' &&
        telemetry.canRightCar && (
          <div className="pointer-events-none fixed inset-x-0 bottom-20 z-30 flex justify-center sm:bottom-24">
            <button
              type="button"
              onClick={handleRightCar}
              className="pointer-events-auto flex items-center gap-2.5 border border-amber-400/80 bg-zinc-950/88 px-5 py-2.5 text-sm font-black tracking-[0.14em] text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.35)] backdrop-blur-md transition active:scale-95 hover:bg-amber-400 hover:text-zinc-950"
              style={{
                clipPath: 'polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%)',
              }}
            >
              <RotateCw className="h-4 w-4 animate-spin" style={{ animationDuration: '2.4s' }} />
              <span>DESVIRAR</span>
              <span className="border border-current/45 bg-current/10 px-1.5 py-0.5 text-[10px] font-bold tracking-normal">
                X
              </span>
            </button>
          </div>
        )}

      {/* Bottom-Left AAA Translucent Chamfered Steering Arrows */}
      {loaded && !inMenu && !paused && !telemetry.raceFinished && telemetry.racePhase === 'racing' && (
        <div
          className={`fixed bottom-0 left-0 z-20 ${
            compactHud ? 'p-3' : 'p-4 sm:p-5'
          }`}
        >
          <ArrowSteeringControl
            steerDeg={telemetry.steerDeg > 2 ? 10 : telemetry.steerDeg < -2 ? -10 : 0}
            onSteerChange={handleSteerChange}
            compact={compactHud}
          />
        </div>
      )}

      {/* Bottom-Right AAA Telemetry Arc & Translucent Drift, Brake & Throttle Pedals */}
      {loaded && !inMenu && !paused && !telemetry.raceFinished && !tuningOpen && !npcOpen && telemetry.racePhase === 'racing' && (
        <div
          className={`pointer-events-none fixed bottom-0 right-0 z-20 flex flex-col items-end ${
            compactHud ? 'p-3 gap-2' : 'p-4 sm:p-5 gap-2.5'
          }`}
        >
          <ArcTachometerHud
            speedKmh={telemetry.speedKmh}
            rpm={telemetry.rpm}
            gear={telemetry.gear}
            gearLabel={telemetry.gearLabel}
            throttle={telemetry.throttle}
            driveMode={flags.driveMode}
            transmissionMode={flags.transmissionMode}
            onCycleDriveMode={cycleDriveMode}
            compact={compactHud}
          />
          <div className="pointer-events-auto flex items-end gap-2.5">
            {flags.transmissionMode === 'manual' && (
              <HurstShifterControl
                gearLabel={telemetry.gearLabel}
                onShiftUp={() => sceneRef.current?.shiftUp()}
                onShiftDown={() => sceneRef.current?.shiftDown()}
                compact={compactHud}
              />
            )}
            <PedalsControl
              throttleActive={telemetry.throttle > 0.05 ? 1 : 0}
              brakeActive={telemetry.brake > 0.05 ? 1 : 0}
              onThrottleChange={handleThrottleChange}
              onBrakeChange={handleBrakeChange}
              handbrakeActive={handbrakeHeld}
              onHandbrakeChange={handleHandbrakeChange}
              compact={compactHud}
            />
          </div>
        </div>
      )}

      {/* Handling / Driving Tuning Panel (aberto pelo menu/pausa ou topo) */}
      {loaded && tuningOpen && (
        <HandlingTuningPanel
          tuning={handlingTuning}
          nativeParams={nativeParams}
          physicsEngine={physicsEngine}
          driveMode={flags.driveMode}
          transmissionMode={flags.transmissionMode}
          steeringMode={steeringMode}
          onChangeTuning={updateHandlingTuning}
          onResetTuning={resetHandlingTuning}
          onChangeNativeParams={updateNativeParams}
          onResetNativeParams={resetNativeParams}
          onChangeDriveMode={handleChangeDriveMode}
          onChangeTransmissionMode={(transmissionMode: TransmissionMode) =>
            updateFlags({ transmissionMode })
          }
          onChangeSteeringMode={handleChangeSteeringMode}
          onClose={() => setTuningOpen(false)}
        />
      )}

      {/* NPC Tuning Panel (aberto pelo menu/pausa ou topo) */}
      {loaded && npcOpen && (
        <NpcTuningPanel
          tuning={npcTuning}
          initialOffsetLeft={tuningOpen}
          onChangeTuning={updateNpcTuning}
          onResetTuning={resetNpcTuning}
          onRespawnNpcs={handleRespawnNpcs}
          onClose={() => setNpcOpen(false)}
        />
      )}

      {/* Menu de pausa (design system) — oculto quando um painel flutuante está aberto */}
      <PauseMenu
        visible={loaded && !inMenu && paused && !tuningOpen && !npcOpen}
        onResume={handleTogglePause}
        onRestart={handleRestartRace}
        onOpenGarage={() => handleExitToMenu('garage')}
        onExitToMenu={() => handleExitToMenu('home')}
        onRecoverToTrack={handleRecoverToTrack}
        settings={settingsBindings}
        npc={npcBindings}
        carName={CAR_SPECS[selectedCarId].name}
      />

      {/* Menu principal (tela inicial) — HUD de corrida fica oculto */}
      {loaded && !errorMsg && inMenu && (
        <GameMenu
          panel={menuPanel}
          onPanelChange={setMenuPanel}
          onPlay={handlePlayFromMenu}
          selectedCarId={selectedCarId}
          switchingCar={switchingCar}
          onCycleCar={handleCycleCarClick}
          onSelectCar={handleSelectCar}
          settings={settingsBindings}
          npc={npcBindings}
          compactHud={compactHud}
        />
      )}

      {/* Ações do sistema na tela de chegada (RaceFinishBanner do VITÓRIA permanece intacto) */}
      {loaded && !inMenu && !paused && (telemetry.raceFinished || finishDebug) && (
        <FinishActions
          onRestart={handleRestartRace}
          onExitToMenu={() => handleExitToMenu('home')}
          onOpenGarage={() => handleExitToMenu('garage')}
        />
      )}

      {/* Dica discreta de atalhos durante a corrida */}
      {loaded && !inMenu && !paused && !telemetry.raceFinished && !compactHud && telemetry.racePhase === 'racing' && (
        <ShortcutHint />
      )}

      {/* WebGL Context Lost Banner */}
      {contextLost && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 px-6 text-center">
          <div className="rounded-2xl border border-white/15 bg-[#141824] px-6 py-4 text-sm text-zinc-200">
            Contexto gráfico WebGL pausado — restaurando renderização...
          </div>
        </div>
      )}
    </div>
  );
}
