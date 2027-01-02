import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { GameMenu } from './components/menu/GameMenu';
import { PauseMenu } from './components/menu/PauseMenu';
import type {
  DevTab,
  HelpTab,
  MenuPanel,
  NpcBindings,
  SettingsBindings,
} from './components/menu/types';
import { HudTopBar, RaceStatusCard, ShortcutHint } from './components/hud/HudShell';
import {
  ArcTachometerHud,
  ArrowSteeringControl,
  getInitialGyroPermission,
  type GyroPermissionResult,
  HurstShifterControl,
  MiniMapRadar,
  PedalsControl,
  RaceStartBanner,
  requestGyroPermissionIfNeeded,
} from './components/DrivingControls';
import { HandlingTuningPanel } from './components/HandlingTuningPanel';
import { getFinishDebugScenario } from './components/hud/finishDebugScenarios';
import { ChampionshipHudChip } from './components/hud/ChampionshipOverlay';
import { RaceResultScreen } from './components/hud/RaceResultScreen';
import { MENU_PANEL_AFTER_RELOAD_KEY } from './components/menu/CircuitsPanel';
import { NpcTuningPanel } from './components/NpcTuningPanel';
import { getCarClass } from './engine/vehicles/carClasses';
import { applyDevModeDocumentFlag, isDevRequested, persistDevMode } from './lib/devMode';
import {
  clearChampionship,
  consumeRaceAutoStart,
  createChampionship,
  getCurrentRound,
  loadChampionship,
  peekRaceAutoStart,
  recordChampionshipRound,
  saveChampionship,
  setRaceAutoStart,
  type ChampionshipClassId,
  type ChampionshipState,
  type RaceAutoStartMode,
} from './engine/race/championship';
import { MAPS, getActiveMapId, setActiveMapId, type MapId } from './engine/world/mapDefs';
import {
  CAR_LIST,
  CAR_SPECS,
  type CarControlFlags,
  type CarHandlingTuning,
  type CarModelId,
  type CarTelemetry,
  DEFAULT_HANDLING_TUNING,
  type DriveMode,
  isPaintRecolorSupported,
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
import { ClassicRacingStudioScene, type CameraPreset } from './engine/scene/studioScene';
import {
  type GraphicsQualityId,
  type ResolvedGraphicsQuality,
  isGraphicsQualityId,
} from './engine/scene/graphicsQuality';
import {
  DEFAULT_ENGINE_NATIVE_PARAMS,
  type EngineNativeParams,
  normalizeEngineNativeParams,
} from './engine/physics/vehiclePhysicsEngine';

const HANDLING_STORAGE_KEY = 'classic_racing_handling_tuning_v2';
const HANDLING_BY_ENGINE_STORAGE_KEY = 'classic_racing_handling_tuning_by_engine_v1';
const ENGINE_NATIVE_STORAGE_KEY = 'classic_racing_engine_native_params_v1';
const NPC_STORAGE_KEY = 'classic_racing_npc_tuning_v7';
const AUDIO_VOLUME_STORAGE_KEY = 'classic_racing_audio_volume';
const STEERING_MODE_STORAGE_KEY = 'classic_racing_steering_mode_v1';
const DRIVE_FLAGS_STORAGE_KEY = 'classic_racing_drive_flags_v1';
const CAR_PAINT_STORAGE_KEY = 'classic_racing_car_paint_v1';

function loadStoredCarPaint(): Record<string, string> {
  try {
    const raw =
      typeof window !== 'undefined' ? window.localStorage.getItem(CAR_PAINT_STORAGE_KEY) : null;
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [carId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) {
        out[carId] = value.toLowerCase();
      }
    }
    return out;
  } catch {
    return {};
  }
}
const GRAPHICS_QUALITY_STORAGE_KEY = 'classic_racing_graphics_quality_v1';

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
  const sceneRef = useRef<ClassicRacingStudioScene | null>(null);
  /** Mapa efetivamente carregado pela cena nesta sessão (para decidir reload da corrida rápida). */
  const loadedMapIdRef = useRef<MapId>(getActiveMapId());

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
  const [selectedCarId, setSelectedCarId] = useState<CarModelId>('muscle');
  const [paintByCar, setPaintByCar] = useState<Record<string, string>>(loadStoredCarPaint);
  const paintByCarRef = useRef(paintByCar);
  paintByCarRef.current = paintByCar;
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
  // Campeonato por classe (persistido em localStorage; sobrevive aos reloads de circuito).
  const [championship, setChampionship] = useState<ChampionshipState | null>(() =>
    loadChampionship(),
  );
  const championshipRef = useRef(championship);
  championshipRef.current = championship;
  const [raceMode, setRaceMode] = useState<'quick' | 'championship'>(() =>
    peekRaceAutoStart() === 'championship' ? 'championship' : 'quick',
  );
  const raceModeRef = useRef(raceMode);
  raceModeRef.current = raceMode;
  const [applyingChampionship, setApplyingChampionship] = useState(false);
  const initialAutoStartModeRef = useRef<RaceAutoStartMode | null>(peekRaceAutoStart());
  const autoStartHandledRef = useRef(false);
  /** true enquanto a corrida de campeonato atual ainda não teve o resultado gravado. */
  const championshipRoundPendingRef = useRef(false);
  const [championshipFocusClass, setChampionshipFocusClass] = useState<ChampionshipClassId | null>(
    null,
  );
  const [quickMapId, setQuickMapId] = useState<MapId>(() => loadedMapIdRef.current);
  const quickMapIdRef = useRef<MapId>(quickMapId);
  quickMapIdRef.current = quickMapId;
  const [helpTab, setHelpTab] = useState<HelpTab>('help');
  const [devMode, setDevMode] = useState<boolean>(() => isDevRequested());
  const [devTab, setDevTab] = useState<DevTab>('circuits');
  useEffect(() => {
    persistDevMode(devMode);
    applyDevModeDocumentFlag(devMode);
  }, [devMode]);
  const [menuPanel, setMenuPanel] = useState<MenuPanel>(() => {
    try {
      // Após aplicar um circuito/campeonato o menu recarrega e reabre no painel salvo.
      const saved =
        typeof window !== 'undefined'
          ? window.sessionStorage.getItem('classic_racing_menu_panel_after_reload')
          : null;
      if (saved === 'classes' || saved === 'garage' || saved === 'settings' || saved === 'help') {
        return saved;
      }
      if (saved === 'circuits' || saved === 'dev') {
        return isDevRequested() ? 'dev' : 'home';
      }
      return 'home';
    } catch {
      return 'home';
    }
  });
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem('classic_racing_menu_panel_after_reload');
      if (
        saved === 'circuits' ||
        saved === 'classes' ||
        saved === 'dev' ||
        saved === 'garage' ||
        saved === 'settings' ||
        saved === 'help'
      ) {
        window.sessionStorage.removeItem('classic_racing_menu_panel_after_reload');
      }
    } catch {
      // ignore
    }
  }, []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // FPS começa desligado por padrão; liga apenas se o usuário salvou '1' (Ajustes/Dev).
  const [showFps, setShowFps] = useState(() => {
    try {
      if (typeof window === 'undefined') return false;
      return window.localStorage.getItem('classic_racing_show_fps') === '1';
    } catch {
      return false;
    }
  });
  const [fps, setFps] = useState(60);
  const [touchUi] = useState(() => {
    try {
      if (typeof window === 'undefined') return false;
      const params = new URLSearchParams(window.location.search);
      if (params.get('touch') === '1') return true;
      return typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false;
    } catch {
      return false;
    }
  });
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

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (sceneRef.current) {
        setCurrentTime(sceneRef.current.getTimeOfDay());
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, []);
  const [handlingTuning, setHandlingTuning] = useState<CarHandlingTuning>(() => {
    try {
      if (typeof window !== 'undefined') {
        // Migrate from the old per-engine map (arcade entry) if present
        const savedMap = window.localStorage.getItem(HANDLING_BY_ENGINE_STORAGE_KEY);
        if (savedMap) {
          const parsed = JSON.parse(savedMap) as Partial<
            Record<string, Partial<CarHandlingTuning>>
          >;
          const entry = parsed.arcade;
          if (entry && typeof entry === 'object') {
            return normalizeHandlingTuning(entry);
          }
        }
        const legacy = window.localStorage.getItem(HANDLING_STORAGE_KEY);
        if (legacy) {
          return normalizeHandlingTuning(JSON.parse(legacy) as Partial<CarHandlingTuning>);
        }
      }
    } catch {
      // Ignore storage or parse errors
    }
    return { ...DEFAULT_HANDLING_TUNING };
  });
  const initialTuningRef = useRef(handlingTuning);

  const [nativeParams, setNativeParams] = useState<EngineNativeParams>(() => {
    try {
      if (typeof window !== 'undefined') {
        // Migrate from the old per-engine map (arcade entry) if present
        const savedMap = window.localStorage.getItem(ENGINE_NATIVE_STORAGE_KEY);
        if (savedMap) {
          const parsed = JSON.parse(savedMap) as Partial<
            Record<string, Partial<EngineNativeParams>>
          >;
          const entry = parsed.arcade ?? parsed;
          if (entry && typeof entry === 'object') {
            return normalizeEngineNativeParams(entry as Partial<EngineNativeParams>);
          }
        }
      }
    } catch {
      // Ignore storage or parse errors
    }
    return { ...DEFAULT_ENGINE_NATIVE_PARAMS };
  });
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
    setHandlingTuning((prev) => {
      const next = normalizeHandlingTuning({ ...prev, ...patch });
      sceneRef.current?.setHandlingTuning(next);
      try {
        window.localStorage.setItem(HANDLING_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const resetHandlingTuning = useCallback(() => {
    const next = { ...DEFAULT_HANDLING_TUNING };
    setHandlingTuning(next);
    sceneRef.current?.setHandlingTuning(next);
    try {
      window.localStorage.setItem(HANDLING_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const updateNativeParams = useCallback((patch: Partial<EngineNativeParams>) => {
    setNativeParams((prev) => {
      const next = normalizeEngineNativeParams({ ...prev, ...patch });
      sceneRef.current?.setEngineNativeParams(next);
      try {
        window.localStorage.setItem(ENGINE_NATIVE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const resetNativeParams = useCallback(() => {
    const next = { ...DEFAULT_ENGINE_NATIVE_PARAMS };
    setNativeParams(next);
    sceneRef.current?.setEngineNativeParams(next);
    try {
      window.localStorage.setItem(ENGINE_NATIVE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage restrictions
    }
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
        if (next) {
          window.localStorage.setItem('classic_racing_show_fps', '1');
        } else {
          window.localStorage.removeItem('classic_racing_show_fps');
        }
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

  /** Entra na grade de largada no modo indicado (corrida rápida ou campeonato). */
  const enterRaceInScene = useCallback(
    (mode: 'quick' | 'championship') => {
      raceModeRef.current = mode;
      setRaceMode(mode);
      championshipRoundPendingRef.current = mode === 'championship';
      setMenuPanel('home');
      setInMenu(false);
      setPaused(false);
      setApplyingChampionship(false);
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
    },
    [cameraPreset],
  );

  const handleSelectQuickMap = useCallback((id: MapId) => {
    quickMapIdRef.current = id;
    setQuickMapId(id);
    setActiveMapId(id);
  }, []);

  // LARGAR no menu → grade de largada (corrida rápida). Troca de circuito e/ou cena montada
  // com os NPCs do campeonato exigem um reload para reconstruir mapa/grid legado.
  const handlePlayFromMenu = useCallback(() => {
    const needsMapReload = quickMapIdRef.current !== loadedMapIdRef.current;
    const needsLegacyGridReload = Boolean(sceneRef.current?.hasCustomNpcLineup());
    if (needsMapReload || needsLegacyGridReload) {
      setRaceAutoStart('quick');
      try {
        window.sessionStorage.removeItem(MENU_PANEL_AFTER_RELOAD_KEY);
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        try {
          window.location.reload();
        } catch {
          // ignore
        }
      }, 80);
      return;
    }
    enterRaceInScene('quick');
  }, [enterRaceInScene]);

  const handleExitToMenu = useCallback((panel: MenuPanel = 'home') => {
    setInMenu(true);
    setMenuPanel(panel);
    raceModeRef.current = 'quick';
    setRaceMode('quick');
    championshipRoundPendingRef.current = false;
    setPaused(false);
    setApplyingChampionship(false);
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

  /**
   * Salva o campeonato, aponta o circuito da rodada atual, marca o auto-start e recarrega
   * a página (a troca de circuito e o grid de NPCs por classe são reconstruídos no load).
   */
  const reloadToChampionshipRound = useCallback((state: ChampionshipState) => {
    const round = getCurrentRound(state) ?? state.rounds[0];
    saveChampionship(state);
    championshipRef.current = state;
    setChampionship(state);
    setRaceAutoStart('championship');
    try {
      window.sessionStorage.setItem(MENU_PANEL_AFTER_RELOAD_KEY, 'classes');
    } catch {
      // ignore
    }
    setActiveMapId(round.mapId);
    setApplyingChampionship(true);
    window.setTimeout(() => {
      try {
        window.location.reload();
      } catch {
        setApplyingChampionship(false);
      }
    }, 350);
  }, []);

  const handleStartChampionship = useCallback(
    (classId: ChampionshipClassId, carId: CarModelId, preview?: ChampionshipState) => {
      const canUsePreview = Boolean(
        preview &&
          preview.classId === classId &&
          preview.playerCarId === carId &&
          getCarClass(preview.playerCarId) === classId &&
          preview.rounds.length === 3,
      );
      const state = canUsePreview && preview ? preview : createChampionship(classId, carId);
      setChampionshipFocusClass(classId);
      reloadToChampionshipRound(state);
    },
    [reloadToChampionshipRound],
  );

  const handleContinueChampionship = useCallback(() => {
    const state = championshipRef.current;
    if (!state || state.status !== 'active') return;
    reloadToChampionshipRound(state);
  }, [reloadToChampionshipRound]);

  const handleAbandonChampionship = useCallback(() => {
    clearChampionship();
    championshipRef.current = null;
    setChampionship(null);
  }, []);

  const handleOpenChampionship = useCallback((classId: ChampionshipClassId) => {
    setChampionshipFocusClass(classId);
    setMenuPanel('classes');
  }, []);

  const handleOpenHelp = useCallback((tab: HelpTab = 'help') => {
    setHelpTab(tab);
    setMenuPanel('help');
  }, []);

  const handleCloseHelp = useCallback(() => {
    setMenuPanel('home');
  }, []);

  const handleToggleDevMode = useCallback(() => {
    const next = !devMode;
    setDevMode(next);
    persistDevMode(next);
    if (next) {
      setMenuPanel('dev');
    } else {
      setTuningOpen(false);
      setNpcOpen(false);
      setMenuPanel((prev) => (prev === 'dev' ? 'home' : prev));
    }
  }, [devMode]);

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

  const persistPaintByCar = useCallback((next: Record<string, string>) => {
    paintByCarRef.current = next;
    setPaintByCar(next);
    try {
      window.localStorage.setItem(CAR_PAINT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const handlePickPaint = useCallback(
    (hex: string) => {
      const normalized = hex.trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/.test(normalized)) return;
      const carId = selectedCarIdRef.current;
      if (!isPaintRecolorSupported(carId)) return;
      const next = { ...paintByCarRef.current, [carId]: normalized };
      persistPaintByCar(next);
      sceneRef.current?.setCarPaintColor(carId, normalized);
    },
    [persistPaintByCar],
  );

  const handleResetPaint = useCallback(() => {
    const carId = selectedCarIdRef.current;
    const current = paintByCarRef.current;
    if (!(carId in current)) return;
    const next = { ...current };
    delete next[carId];
    persistPaintByCar(next);
    sceneRef.current?.setCarPaintColor(carId, null);
  }, [persistPaintByCar]);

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
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;

  /** Grava o resultado da rodada atual (idempotente) quando a corrida de campeonato termina. */
  const recordFinishedChampionshipRace = useCallback(
    (state: ChampionshipState | null, t: CarTelemetry): ChampionshipState | null => {
      if (!state || state.status !== 'active') return state;
      if (!championshipRoundPendingRef.current) return state;
      const round = state.rounds[state.currentRound];
      if (!round || round.completed) return state;
      if (!t.raceFinished || t.standings.length === 0) return state;
      const next = recordChampionshipRound(
        state,
        t.standings,
        Boolean(t.finishSummary?.fastestLapOfRace),
      );
      if (next === state) return state;
      championshipRoundPendingRef.current = false;
      saveChampionship(next);
      championshipRef.current = next;
      return next;
    },
    [],
  );

  useEffect(() => {
    if (!loaded || finishDebug) return;
    if (raceModeRef.current !== 'championship') return;
    if (!telemetry.raceFinished) return;
    const current = championshipRef.current;
    if (!current) return;
    const next = recordFinishedChampionshipRace(current, telemetry);
    if (next && next !== current) {
      setChampionship(next);
    }
  }, [loaded, finishDebug, telemetry, recordFinishedChampionshipRace]);

  /**
   * Ação principal da tela de chegada: no campeonato avança para a próxima rodada (ou
   * mostra a classificação final); na corrida rápida mantém a Revanche.
   */
  const handleFinishPrimaryAction = useCallback(() => {
    if (raceModeRef.current === 'championship' && championshipRef.current) {
      const currentRoundState = championshipRef.current;
      const recorded =
        recordFinishedChampionshipRace(currentRoundState, telemetryRef.current) ??
        currentRoundState;
      if (recorded !== currentRoundState) {
        setChampionship(recorded);
      }
      if (recorded.status === 'completed') {
        setChampionshipFocusClass(recorded.classId);
        handleExitToMenu('classes');
        return;
      }
      const nextRound = getCurrentRound(recorded);
      if (!nextRound) return;
      saveChampionship(recorded);
      setRaceAutoStart('championship');
      try {
        window.sessionStorage.setItem(MENU_PANEL_AFTER_RELOAD_KEY, 'classes');
      } catch {
        // ignore
      }
      setActiveMapId(nextRound.mapId);
      setApplyingChampionship(true);
      window.setTimeout(() => {
        try {
          window.location.reload();
        } catch {
          setApplyingChampionship(false);
        }
      }, 250);
      return;
    }
    handleRestartRace();
  }, [handleExitToMenu, handleRestartRace, recordFinishedChampionshipRace]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Campeonato: só monta NPCs da classe quando o reload veio de um auto-start de campeonato.
    const initialChamp = championshipRef.current;
    const initialAutoStart = initialAutoStartModeRef.current;
    const initialNpcAssignments =
      initialAutoStart === 'championship' &&
      initialChamp &&
      initialChamp.status === 'active' &&
      getCurrentRound(initialChamp)
        ? (getCurrentRound(initialChamp)?.npcLineup.map((npc) => ({
            npcId: npc.npcId,
            carId: npc.carId,
          })) ?? null)
        : null;

    const studio = new ClassicRacingStudioScene(
      container,
      {
        onLoaded: () => setLoaded(true),
        onError: (msg) => setErrorMsg(msg),
        onTelemetry: (t) => {
          if (!inMenuRef.current) setTelemetry(t);
        },
        onContextLost: (lost) => setContextLost(lost),
      },
      {
        graphicsQuality: initialGraphicsQualityRef.current,
        npcCarAssignments: initialNpcAssignments,
      },
    );

    for (const [carId, hex] of Object.entries(paintByCarRef.current)) {
      if (isPaintRecolorSupported(carId)) {
        studio.setCarPaintColor(carId as CarModelId, hex);
      }
    }
    studio.setFlags(initialFlagsRef.current);
    studio.setHandlingTuning(initialTuningRef.current);
    studio.setEngineNativeParams(initialNativeParamsRef.current);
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
      if (carHudTimerRef.current !== null) {
        window.clearTimeout(carHudTimerRef.current);
      }
      studio.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Auto-start após reload: inicia a rodada do campeonato (carro da classe + NPCs sorteados)
  // ou entra direto na grade da corrida rápida.
  useEffect(() => {
    if (!loaded || autoStartHandledRef.current) return;
    autoStartHandledRef.current = true;
    const mode = consumeRaceAutoStart();
    if (!mode) return;
    if (mode === 'championship') {
      const state = championshipRef.current;
      const round = state ? getCurrentRound(state) : null;
      if (!state || !round) return;
      const studio = sceneRef.current;
      let cancelled = false;
      setApplyingChampionship(true);
      void (async () => {
        try {
          if (studio) await studio.setPlayerCar(state.playerCarId);
        } finally {
          if (cancelled) return;
          selectedCarIdRef.current = state.playerCarId;
          setSelectedCarId(state.playerCarId);
          enterRaceInScene('championship');
        }
      })();
      return () => {
        cancelled = true;
      };
    }
    if (mode === 'quick') {
      enterRaceInScene('quick');
    }
  }, [loaded, enterRaceInScene]);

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
      __classicRacing?: {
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
        triggerRollover?: (rollRate?: number) => boolean;
        triggerBackfire?: () => boolean;
        getRolloverState?: () => unknown;
        dropBelowTrack?: () => boolean;
        teleportTo?: (t: number, lateral?: number) => boolean;
        forceRacing?: () => boolean;
        setSpeed?: (speed: number) => boolean;
        collidersNear?: (x: number, z: number, radius?: number) => Array<Record<string, number | string>>;
        simulateCarHit?: (opts: {
          closing: number;
          side: 'left' | 'right' | 'rear' | 'front' | 'rear-left' | 'front-right';
          otherMass?: number;
          impulse?: number;
        }) => boolean;
        getNpcDots?: () => unknown;
        getChampionshipState?: () => ChampionshipState | null;
        getNpcLineup?: () => unknown;
        getSelectedCarId?: () => CarModelId;
        getRaceMode?: () => 'quick' | 'championship';
        debugSkipCountdown?: () => boolean;
      };
    };
    w.__classicRacing = {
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
            triggerRollover: (rollRate?: number) =>
              sceneRef.current?.debugTriggerRollover(rollRate) ?? false,
            triggerBackfire: () => sceneRef.current?.debugTriggerBackfire() ?? false,
            getRolloverState: () => sceneRef.current?.debugGetRolloverState() ?? null,
            dropBelowTrack: () => sceneRef.current?.debugDropBelowTrack() ?? false,
            teleportTo: (t: number, lateral?: number) =>
              sceneRef.current?.debugTeleportTo(t, lateral) ?? false,
            forceRacing: () => sceneRef.current?.debugForceRacing() ?? false,
            setSpeed: (speed: number) => sceneRef.current?.debugSetSpeed(speed) ?? false,
            collidersNear: (x: number, z: number, radius?: number) =>
              sceneRef.current?.debugCollidersNear(x, z, radius) ?? [],
            simulateCarHit: (opts) => sceneRef.current?.debugSimulateCarHit(opts) ?? false,
            getNpcDots: () => sceneRef.current?.debugGetNpcDots() ?? [],
            getChampionshipState: () => championshipRef.current,
            getNpcLineup: () => sceneRef.current?.debugGetNpcLineup() ?? [],
            getSelectedCarId: () => selectedCarIdRef.current,
            getRaceMode: () => raceModeRef.current,
          }
        : {}),
    };
    return () => {
      delete w.__classicRacing;
    };
  }, [loaded]);

  useEffect(() => {
    const isInteractiveFocus = () => {
      const ae = document.activeElement;
      return (
        ae instanceof HTMLElement &&
        (ae.tagName === 'BUTTON' ||
          ae.tagName === 'A' ||
          ae.tagName === 'INPUT' ||
          ae.tagName === 'SELECT' ||
          ae.tagName === 'TEXTAREA' ||
          ae.getAttribute('role') === 'button' ||
          ae.isContentEditable)
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const isTextInput =
        (e.target instanceof HTMLInputElement && e.target.type !== 'range') ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable);
      if (isTextInput) return;

      // Atalhos globais de menu/pausa: F1 abre Ajuda; Ctrl+Shift+D alterna o modo DEV.
      if (e.code === 'F1' && inMenu) {
        e.preventDefault();
        handleOpenHelp('help');
        return;
      }
      if (e.ctrlKey && e.shiftKey && (e.code === 'KeyD' || e.key.toLowerCase() === 'd')) {
        if (inMenu || paused) {
          e.preventDefault();
          handleToggleDevMode();
          return;
        }
      }

      if (inMenu) {
        // O menu (GameMenu + painéis/modais) é dono de Esc/setas/Enter/clique.
        // Overlays de DEV abertos pelo painel fecham primeiro, sem navegar o menu.
        if (e.code === 'Escape' && (tuningOpen || npcOpen)) {
          e.stopImmediatePropagation();
          setTuningOpen(false);
          setNpcOpen(false);
        }
        return;
      }

      if (!loaded) return;

      // Overlays de desenvolvimento (dirigibilidade / NPCs) fecham antes de pausar.
      if (e.code === 'Escape' && (tuningOpen || npcOpen)) {
        setTuningOpen(false);
        setNpcOpen(false);
        return;
      }

      // Pausa: PauseMenu é dono do teclado (Esc, setas, Tab, Enter).
      if (paused) return;

      const finished = telemetry.raceFinished || Boolean(finishDebug);
      if (e.code === 'Escape') {
        if (finished) {
          handleExitToMenu('home');
        } else {
          handleTogglePause();
        }
        return;
      }

      if (finished) {
        if (e.code === 'Enter' && !isInteractiveFocus()) {
          e.preventDefault();
          handleFinishPrimaryAction();
        }
        return;
      }

      if (e.code === 'KeyE' && devMode) {
        e.preventDefault();
        sceneRef.current?.adjustTimeOfDay(1);
        setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
      } else if (e.code === 'KeyQ' && devMode) {
        e.preventDefault();
        sceneRef.current?.adjustTimeOfDay(-1);
        setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
      } else if (e.code === 'KeyG' && devMode) {
        e.preventDefault();
        cycleGraphicsQuality();
      } else if (e.code === 'KeyU') {
        e.preventDefault();
        handleRecoverToTrack();
      } else if (
        e.code === 'KeyX' &&
        telemetry.racePhase === 'racing' &&
        telemetry.canRightCar
      ) {
        e.preventDefault();
        handleRightCar();
      } else if (e.code === 'Enter') {
        if (telemetry.racePhase === 'ready' && !isInteractiveFocus()) {
          e.preventDefault();
          handleStartRace();
        }
      } else if (e.code === 'KeyC') {
        cycleCamera();
      } else if (e.code === 'KeyM') {
        cycleDriveMode();
      } else if (e.code === 'KeyL') {
        updateFlags({ headlightsOn: !flags.headlightsOn });
      } else if (e.code === 'KeyB') {
        handleHorn();
      } else if (e.code === 'Space') {
        if (!isInteractiveFocus()) e.preventDefault();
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
    devMode,
    finishDebug,
    flags.headlightsOn,
    handleExitToMenu,
    handleFinishPrimaryAction,
    handleHorn,
    handleOpenHelp,
    handleRecoverToTrack,
    handleRightCar,
    handleStartRace,
    handleToggleDevMode,
    handleTogglePause,
    inMenu,
    loaded,
    npcOpen,
    paused,
    telemetry.canRightCar,
    telemetry.raceFinished,
    telemetry.racePhase,
    tuningOpen,
    updateFlags,
  ]);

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

  const championshipInRace =
    raceMode === 'championship' && championship && !finishDebug ? championship : null;
  const championshipCurrentRound = championshipInRace
    ? getCurrentRound(championshipInRace)
    : null;
  const activeMapDef = MAPS[getActiveMapId()] ?? MAPS.coast;
  const pauseContextLabel =
    championshipInRace && championshipCurrentRound
      ? `Classe ${championshipInRace.classId} · Rodada ${
          championshipCurrentRound.roundIndex + 1
        }/3 · ${championshipCurrentRound.circuitName}`
      : `Corrida rápida · ${activeMapDef.name}`;
  const hudMounted = loaded && !inMenu && !(telemetry.raceFinished || finishDebug);
  const showTouchControls = touchUi || compactHud;
  const racingActive =
    loaded && !inMenu && !paused && !telemetry.raceFinished && !finishDebug;

  return (
    <div className="relative w-full h-full bg-[#0d0f13] overflow-hidden select-none">
      {/* Dedicated 3D WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Initial Loading Overlay */}
      {!loaded && !errorMsg && (
        <div className="ch-ui ch-loading">
          <div className="ch-loading-title">CLASSIC RACING</div>
          <div className="ch-loading-bar" aria-hidden="true">
            <span />
          </div>
          <p className="ch-loading-text">CARREGANDO…</p>
        </div>
      )}

      {/* Model Load Error Fallback */}
      {errorMsg && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-[#10131d] px-6 text-center">
          <div className="font-display text-lg font-bold uppercase tracking-[0.12em] text-red-400">
            ERRO AO INICIAR
          </div>
          <p className="max-w-sm text-sm text-zinc-300">{errorMsg}</p>
          <button
            type="button"
            className="mt-1 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-100 hover:bg-white/20"
            onClick={() => {
              try {
                window.location.reload();
              } catch {
                // ignore
              }
            }}
          >
            Recarregar
          </button>
        </div>
      )}

      {/* HUD em corrida (enxuto): status, minimapa, pausa, velocímetro e avisos */}
      {hudMounted && (
        <div
          className="cr-hud-root"
          data-testid="hud-root"
          style={{ position: 'fixed', inset: 0, zIndex: 10, pointerEvents: 'none' }}
        >
          {/* Top-Left HUD: status da corrida + minimapa */}
          {telemetry.racePhase === 'racing' && (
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
                compact={compactHud}
              />
              <div className="ch-ui ch-minimap-wrap" data-testid="hud-minimap">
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

          {/* Top-Right HUD: PAUSA [Esc] + FPS opcional */}
          <HudTopBar
            compactHud={compactHud}
            showFps={showFps}
            fps={fps}
            onOpenPause={handleTogglePause}
          />

          {/* Start / countdown / GO */}
          {!paused && (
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

          {/* Chip de campeonato durante a rodada (classe · rodada · circuito) */}
          {!paused && championshipInRace && championshipCurrentRound && (
            <ChampionshipHudChip championship={championshipInRace} compact={compactHud} />
          )}

          {/* Quick Right-Car Button (rollover / side-stuck recovery) */}
          {racingActive && telemetry.racePhase === 'racing' && telemetry.canRightCar && (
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

          {/* Controles de toque: apenas (pointer: coarse), compacto ou ?touch=1 */}
          {showTouchControls && racingActive && telemetry.racePhase === 'racing' && (
            <div
              className={`cr-touch-controls fixed bottom-0 left-0 z-20 ${
                compactHud ? 'p-3' : 'p-4 sm:p-5'
              }`}
              data-testid="hud-touch-controls"
            >
              <ArrowSteeringControl
                steerDeg={telemetry.steerDeg > 2 ? 10 : telemetry.steerDeg < -2 ? -10 : 0}
                onSteerChange={handleSteerChange}
                compact={compactHud}
              />
            </div>
          )}

          {/* Rodapé-direita: velocímetro + marcha (+ pedais/shifter só em toque/compacto) */}
          {racingActive &&
            !tuningOpen &&
            !npcOpen &&
            telemetry.racePhase === 'racing' && (
              <div
                className={`pointer-events-none fixed bottom-0 right-0 z-20 flex flex-col items-end ${
                  compactHud ? 'p-3 gap-2' : 'p-4 sm:p-5 gap-2.5'
                }`}
              >
                <ArcTachometerHud
                  speedKmh={telemetry.speedKmh}
                  gear={telemetry.gear}
                  gearLabel={telemetry.gearLabel}
                  compact={compactHud}
                />
                {showTouchControls && (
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
                )}
              </div>
            )}
        </div>
      )}

      {/* Handling / Driving Tuning Panel (somente DEV) */}
      {loaded && devMode && tuningOpen && (
        <HandlingTuningPanel
          tuning={handlingTuning}
          nativeParams={nativeParams}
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

      {/* NPC Tuning Panel (somente DEV) */}
      {loaded && devMode && npcOpen && (
        <NpcTuningPanel
          tuning={npcTuning}
          initialOffsetLeft={tuningOpen}
          onChangeTuning={updateNpcTuning}
          onResetTuning={resetNpcTuning}
          onRespawnNpcs={handleRespawnNpcs}
          onClose={() => setNpcOpen(false)}
        />
      )}

      {/* Menu de pausa — oculto quando um painel flutuante de DEV está aberto */}
      <PauseMenu
        visible={loaded && !inMenu && paused && !tuningOpen && !npcOpen}
        onResume={handleTogglePause}
        onRestart={handleRestartRace}
        onExitToMenu={() => handleExitToMenu('home')}
        settings={settingsBindings}
        contextLabel={pauseContextLabel}
        compact={compactHud}
      />

      {/* Medidor de FPS opcional no menu (padrão OFF; liga em Ajustes/Dev) */}
      {loaded && !errorMsg && inMenu && showFps && (
        <div
          className="ch-ui pointer-events-none fixed bottom-12 right-4 z-[70]"
          aria-label="Medidor de FPS no menu"
        >
          <div
            className={`ch-fps ${fps >= 50 ? 'is-good' : fps >= 30 ? 'is-mid' : 'is-bad'}`}
            aria-label={`${fps} quadros por segundo`}
          >
            <span className="ch-fps-num">{fps}</span>
            <span className="ch-fps-unit">FPS</span>
          </div>
        </div>
      )}

      {/* Menu principal (shell enxuto: Home / Campeonato / Garagem / Ajustes / Ajuda / Dev) */}
      {loaded && !errorMsg && inMenu && (
        <GameMenu
          panel={menuPanel}
          onPanelChange={setMenuPanel}
          onPlay={handlePlayFromMenu}
          selectedCarId={selectedCarId}
          switchingCar={switchingCar}
          onCycleCar={handleCycleCarClick}
          onSelectCar={handleSelectCar}
          paintHex={paintByCar[selectedCarId] ?? null}
          paintSupported={isPaintRecolorSupported(selectedCarId)}
          onPickPaint={handlePickPaint}
          onResetPaint={handleResetPaint}
          quickMapId={quickMapId}
          onSelectQuickMap={handleSelectQuickMap}
          championship={championship}
          applyingChampionship={applyingChampionship}
          initialClassId={championshipFocusClass}
          onOpenChampionship={handleOpenChampionship}
          onStartChampionship={handleStartChampionship}
          onContinueChampionship={handleContinueChampionship}
          onAbandonChampionship={handleAbandonChampionship}
          settings={settingsBindings}
          npc={npcBindings}
          compactHud={compactHud}
          devMode={devMode}
          onToggleDevMode={handleToggleDevMode}
          helpTab={helpTab}
          onOpenHelp={handleOpenHelp}
          onCloseHelp={handleCloseHelp}
          devTab={devTab}
          onDevTabChange={setDevTab}
        />
      )}

      {/* Tela de resultado unificada (corrida rápida e campeonato) */}
      {loaded && !inMenu && !paused && (telemetry.raceFinished || finishDebug) && (
        <RaceResultScreen
          mode={championshipInRace ? 'championship' : 'quick'}
          isVictory={finishDebug ? finishDebug.isVictory : telemetry.isVictory}
          position={finishDebug ? finishDebug.position : telemetry.position}
          totalRaceMs={finishDebug ? finishDebug.totalRaceMs : telemetry.totalRaceMs}
          bestLapMs={finishDebug ? finishDebug.bestLapMs : telemetry.bestLapMs}
          standings={finishDebug ? finishDebug.standings : telemetry.standings}
          finishSummary={finishDebug ? finishDebug.finishSummary : telemetry.finishSummary ?? null}
          compact={compactHud}
          vehicleName={CAR_SPECS[selectedCarId].name}
          championship={championshipInRace}
          applyingChampionship={applyingChampionship}
          onPrimary={handleFinishPrimaryAction}
          onOpenGarage={() => handleExitToMenu('garage')}
          onExit={() => handleExitToMenu('home')}
        />
      )}

      {/* Dica contextual de atalhos durante a corrida (some em ~8 s) */}
      {loaded &&
        !inMenu &&
        !paused &&
        !telemetry.raceFinished &&
        !finishDebug &&
        telemetry.racePhase === 'racing' && <ShortcutHint compact={compactHud} />}

      {/* WebGL Context Lost Banner */}
      {contextLost && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 px-6 text-center">
          <div className="rounded-2xl border border-white/15 bg-[#141824] px-6 py-4 text-sm text-zinc-200">
            RESTAURANDO GRÁFICOS…
          </div>
        </div>
      )}
    </div>
  );
}
