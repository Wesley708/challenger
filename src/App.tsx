import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Car,
  ChevronLeft,
  ChevronRight,
  Eye,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Users,
  Video,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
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
} from './engine/carMechanics';
import {
  DEFAULT_NPC_TUNING,
  normalizeNpcTuning,
  type NpcTuningConfig,
} from './engine/npcRacers';
import { ChallengerStudioScene, type CameraPreset } from './engine/studioScene';

const HANDLING_STORAGE_KEY = 'challenger_handling_tuning_v2';
const NPC_STORAGE_KEY = 'challenger_npc_tuning_v7';
const AUDIO_VOLUME_STORAGE_KEY = 'challenger_audio_volume';
const STEERING_MODE_STORAGE_KEY = 'challenger_steering_mode_v1';
const DRIVE_FLAGS_STORAGE_KEY = 'challenger_drive_flags_v1';

const CAMERA_ORDER: CameraPreset[] = ['chase', 'hood', 'studio', 'suspension', 'fox'];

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
  nitro: 1,
  nitroActive: false,
  npcDots: [],
  standings: [],
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ChallengerStudioScene | null>(null);

  const [loaded, setLoaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const [telemetry, setTelemetry] = useState<CarTelemetry>(INITIAL_TELEMETRY);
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
  const [selectedCarId, setSelectedCarId] = useState<CarModelId>('challenger');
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
  const [currentTime, setCurrentTime] = useState(17.5);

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
      const saved =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(HANDLING_STORAGE_KEY)
          : null;
      if (saved) {
        return normalizeHandlingTuning(JSON.parse(saved) as Partial<CarHandlingTuning>);
      }
    } catch {
      // Ignore storage or parse errors
    }
    return { ...DEFAULT_HANDLING_TUNING };
  });
  const initialTuningRef = useRef(handlingTuning);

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
      window.localStorage.removeItem(HANDLING_STORAGE_KEY);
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

  const handleToggleFoxCamera = useCallback(() => {
    setCameraPreset((prev) => {
      const next: CameraPreset = prev === 'fox' ? 'chase' : 'fox';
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
          nitro: false,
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

  const handleTogglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      if (next) {
        setHandbrakeHeld(false);
        sceneRef.current?.setVirtualInput({
          throttle: 0,
          brake: 0,
          steerInput: 0,
          handbrake: false,
          nitro: false,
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
      nitro: false,
    });
    sceneRef.current?.setPaused(false);
    sceneRef.current?.resetCar();
  }, []);

  const handleStartRace = useCallback(() => {
    sceneRef.current?.startRaceCountdown();
  }, []);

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

  const handleNitroChange = useCallback((nitro: boolean) => {
    sceneRef.current?.setVirtualInput({ nitro });
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const studio = new ChallengerStudioScene(container, {
      onLoaded: () => setLoaded(true),
      onError: (msg) => setErrorMsg(msg),
      onTelemetry: (t) => setTelemetry(t),
      onContextLost: (lost) => setContextLost(lost),
    });

    studio.setFlags(initialFlagsRef.current);
    studio.setHandlingTuning(initialTuningRef.current);
    studio.setNpcTuning(initialNpcTuningRef.current);
    studio.setAudioVolume(initialVolumeRef.current);
    if (initialVolumeRef.current === 0) {
      studio.toggleAudio(false);
    }
    sceneRef.current = studio;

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
  }, [loaded, applyVolume]);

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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const isTextInput =
        (e.target instanceof HTMLInputElement && e.target.type !== 'range') ||
        e.target instanceof HTMLTextAreaElement;
      if (isTextInput) return;

      if (e.code === 'KeyE' && loaded) {
        e.preventDefault();
        sceneRef.current?.adjustTimeOfDay(1);
        setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
      } else if (e.code === 'KeyQ' && loaded) {
        e.preventDefault();
        sceneRef.current?.adjustTimeOfDay(-1);
        setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
      } else if (e.code === 'Escape' && loaded) {
        if ((tuningOpen || npcOpen) && !paused) {
          setTuningOpen(false);
          setNpcOpen(false);
        } else {
          handleTogglePause();
        }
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
    flags.headlightsOn,
    handleHorn,
    handleRestartRace,
    handleStartRace,
    handleTogglePause,
    loaded,
    npcOpen,
    paused,
    telemetry.raceFinished,
    telemetry.racePhase,
    tuningOpen,
    updateFlags,
  ]);

  return (
    <div className="relative w-full h-full bg-[#0d0f13] overflow-hidden select-none">
      {/* Dedicated 3D WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Initial Loading Overlay */}
      {!loaded && !errorMsg && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-[#10131d] px-6 text-center">
          <div className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-white">
            1970 DODGE CHALLENGER R/T
          </div>
          <div className="w-64 h-2 rounded-full bg-zinc-800 overflow-hidden">
            <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-red-600 to-amber-500" />
          </div>
          <p className="text-xs sm:text-sm text-zinc-400">
            Carregando circuito 3D, física V8 e rivais...
          </p>
        </div>
      )}

      {/* Model Load Error Fallback */}
      {errorMsg && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-[#10131d] px-6 text-center">
          <div className="font-display text-lg font-bold text-red-400">Erro ao iniciar pista 3D</div>
          <p className="max-w-sm text-sm text-zinc-300">{errorMsg}</p>
        </div>
      )}

      {/* Top-Left AAA Floating HUD (No dark boxes/backgrounds) */}
      {loaded && (
        <div
          className={`pointer-events-none fixed top-0 left-0 z-10 flex flex-col items-start gap-1.5 ${
            compactHud ? 'p-3' : 'p-4 sm:p-5'
          }`}
        >
          <RaceHudStrip
            lap={telemetry.lap}
            totalLaps={telemetry.totalLaps}
            position={telemetry.position}
            totalRacers={telemetry.totalRacers}
            lapTimeMs={telemetry.lapTimeMs}
            compact={compactHud}
          />
          <MiniMapRadar
            posX={telemetry.posX}
            posZ={telemetry.posZ}
            yawRad={telemetry.yawRad}
            npcDots={telemetry.npcDots}
            playerColor={CAR_SPECS[selectedCarId].standingsColor}
            compact={compactHud}
          />
        </div>
      )}

      {/* Top-Right Minimalist Translucent Glassmorphism Circular Buttons */}
      {loaded && (
        <div
          className={`fixed top-0 right-0 z-20 flex flex-col items-end ${
            compactHud ? 'p-3 gap-2' : 'p-4 sm:p-5 gap-2.5'
          }`}
        >
          <div className={`flex items-center ${compactHud ? 'gap-1.5' : 'gap-2.5 sm:gap-3'}`}>
            {(() => {
              const { timeStr, isNight } = formatTimeOfDay(currentTime);
              return (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setTimePickerOpen((prev) => !prev)}
                    aria-label="Ajustar horário do dia"
                    title="Horário do dia (Q / E)"
                    className={`h-11 sm:h-12 px-3.5 rounded-2xl border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center gap-2 text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
                  >
                    {isNight ? (
                      <Moon className="w-4 h-4 text-sky-300" strokeWidth={2.2} />
                    ) : (
                      <Sun className="w-4 h-4 text-amber-400" strokeWidth={2.2} />
                    )}
                    <span className="font-display text-xs sm:text-sm font-bold tracking-wider">{timeStr}</span>
                  </button>

                  {timePickerOpen && (
                    <div className="absolute right-0 top-full mt-2 w-72 rounded-2xl border border-white/25 bg-[#0b0f17]/95 p-4 shadow-[0_20px_50px_rgba(0,0,0,0.7)] backdrop-blur-xl z-30 space-y-3.5 text-left">
                      <div className="flex items-center justify-between">
                        <span className="font-display text-xs font-bold uppercase tracking-wider text-white/80">Ciclo Dia / Noite</span>
                        <span className="font-display text-xs font-bold text-amber-300">{timeStr}</span>
                      </div>

                      {/* Slider 00:00 - 23:59 */}
                      <div className="space-y-1">
                        <input
                          type="range"
                          min={0}
                          max={24}
                          step={0.05}
                          value={currentTime}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            setCurrentTime(val);
                            sceneRef.current?.setTimeOfDay(val);
                          }}
                          className="w-full accent-amber-400 cursor-pointer"
                        />
                        <div className="flex justify-between text-[10px] text-white/50 font-display">
                          <span>00:00</span>
                          <span>06:00</span>
                          <span>12:00</span>
                          <span>18:00</span>
                          <span>24:00</span>
                        </div>
                      </div>

                      {/* Quick Shortcut Buttons */}
                      <div className="grid grid-cols-4 gap-1.5">
                        {[
                          { hour: 6, label: '06:00 Amanhecer' },
                          { hour: 12, label: '12:00 Meio-Dia' },
                          { hour: 17.5, label: '17:30 Pôr do Sol' },
                          { hour: 22, label: '22:00 Noite' },
                        ].map((item) => (
                          <button
                            key={item.hour}
                            type="button"
                            onClick={() => {
                              setCurrentTime(item.hour);
                              sceneRef.current?.setTimeOfDay(item.hour);
                            }}
                            className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 py-1.5 px-1 font-display text-[10px] font-bold text-white/90 text-center transition-colors cursor-pointer"
                          >
                            {item.label.split(' ')[0]}
                          </button>
                        ))}
                      </div>

                      {/* Tactile -1h [Q] and +1h [E] buttons */}
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10">
                        <button
                          type="button"
                          onClick={() => {
                            sceneRef.current?.adjustTimeOfDay(-1);
                            setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
                          }}
                          className="rounded-xl border border-white/20 bg-black/40 hover:bg-black/60 py-2 font-display text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" /> -1h [Q]
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            sceneRef.current?.adjustTimeOfDay(1);
                            setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
                          }}
                          className="rounded-xl border border-white/20 bg-black/40 hover:bg-black/60 py-2 font-display text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          +1h [E] <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
            <div className="relative">
              <button
                type="button"
                onClick={() => void handleCycleCar()}
                disabled={switchingCar}
                aria-label={`Trocar carro (${CAR_SPECS[selectedCarId].shortName})`}
                title={`Trocar carro: ${CAR_SPECS[selectedCarId].name}`}
                className={`${
                  compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
                } relative rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer disabled:opacity-60`}
              >
                <Car className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
                <span
                  className="absolute bottom-1.5 right-1.5 w-2 h-2 rounded-full border border-white/80 shadow-sm"
                  style={{ backgroundColor: CAR_SPECS[selectedCarId].swatchHex }}
                />
              </button>

              {carHudVisible && (
                <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-2 rounded-lg border border-white/25 bg-[#0b0f17]/92 px-2.5 py-1.5 shadow-[0_10px_24px_rgba(0,0,0,0.55)] flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: CAR_SPECS[selectedCarId].swatchHex }}
                  />
                  <span className="font-display text-[11px] font-bold text-white leading-none">
                    {switchingCar ? 'Trocando...' : CAR_SPECS[selectedCarId].shortName}
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleToggleNpc}
              aria-label="Configurar NPCs"
              aria-expanded={npcOpen}
              title="NPCs & Rivais (Q)"
              className={`${
                compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
              } rounded-full border flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer ${
                npcOpen
                  ? 'border-white bg-white/35 shadow-[0_0_18px_rgba(255,255,255,0.55),inset_0_1px_1px_rgba(255,255,255,0.65)]'
                  : 'border-white/45 bg-[#0f172a]/55 hover:bg-[#1e293b]/70 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)]'
              }`}
            >
              <Users
                className={compactHud ? 'w-4 h-4' : 'w-5 h-5'}
                strokeWidth={2.2}
              />
            </button>

            <button
              type="button"
              onClick={handleToggleTuning}
              aria-label="Configurar dirigibilidade"
              aria-expanded={tuningOpen}
              title="Dirigibilidade (E)"
              className={`${
                compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
              } rounded-full border flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer ${
                tuningOpen
                  ? 'border-cyan-300 bg-cyan-400/35 shadow-[0_0_18px_rgba(34,211,238,0.55),inset_0_1px_1px_rgba(255,255,255,0.55)]'
                  : 'border-white/45 bg-[#0f172a]/55 hover:bg-[#1e293b]/70 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)]'
              }`}
            >
              <SlidersHorizontal
                className={compactHud ? 'w-4 h-4' : 'w-5 h-5'}
                strokeWidth={2.2}
              />
            </button>

            <button
              type="button"
              onClick={handleToggleFoxCamera}
              aria-label="Inspecionar raposa 3D"
              aria-pressed={cameraPreset === 'fox'}
              title="Ver Raposa 3D"
              className={`${
                compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
              } rounded-full border flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer ${
                cameraPreset === 'fox'
                  ? 'border-orange-300 bg-orange-500/45 shadow-[0_0_18px_rgba(249,115,22,0.55),inset_0_1px_1px_rgba(255,255,255,0.6)]'
                  : 'border-white/45 bg-[#0f172a]/55 hover:bg-[#1e293b]/70 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)]'
              }`}
            >
              <Eye className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
            </button>

            <button
              type="button"
              onClick={cycleCamera}
              aria-label="Alternar câmera"
              title="Câmera (C)"
              className={`${
                compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
              } rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
            >
              <Video
                className={compactHud ? 'w-4 h-4 fill-white' : 'w-5 h-5 fill-white'}
                strokeWidth={1.8}
              />
            </button>

            <div className="relative">
              <button
                ref={muteBtnRef}
                type="button"
                onClick={handleToggleAudio}
                aria-label={audioOn && volume > 0 ? `Silenciar som (volume ${volume}%)` : 'Ativar som'}
                title={
                  audioOn && volume > 0
                    ? `Som: ${volume}% (Scroll para ajustar 0–100)`
                    : 'Som desativado (Scroll para aumentar 0–100)'
                }
                className={`${
                  compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
                } rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
              >
                {!audioOn || volume === 0 ? (
                  <VolumeX className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
                ) : volume < 50 ? (
                  <Volume1 className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
                ) : (
                  <Volume2 className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
                )}
              </button>

              {volumeHudVisible && (
                <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-2 w-16 rounded-lg border border-white/25 bg-[#0b0f17]/92 px-2 py-1.5 shadow-[0_10px_24px_rgba(0,0,0,0.55)] flex flex-col items-center gap-1">
                  <span className="font-display text-[11px] font-bold tabular-nums text-white leading-none whitespace-nowrap">
                    {audioOn ? volume : 0}%
                  </span>
                  <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-cyan-400 transition-[width] duration-75"
                      style={{ width: `${audioOn ? volume : 0}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              className={`${
                compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
              } rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
            >
              {isFullscreen ? (
                <Minimize className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
              ) : (
                <Maximize className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
              )}
            </button>

            <button
              type="button"
              onClick={handleTogglePause}
              aria-label={paused ? 'Retomar corrida' : 'Pausar corrida'}
              title={paused ? 'Retomar (Esc)' : 'Pausar (Esc)'}
              className={`${
                compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
              } rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
            >
              {paused ? (
                <Play
                  className={compactHud ? 'w-4 h-4 fill-white ml-0.5' : 'w-5 h-5 fill-white ml-0.5'}
                  strokeWidth={2}
                />
              ) : (
                <Pause
                  className={compactHud ? 'w-4 h-4 fill-white' : 'w-5 h-5 fill-white'}
                  strokeWidth={2}
                />
              )}
            </button>
          </div>

          {showFps && (
            <div className="pointer-events-none select-none flex items-baseline gap-1 font-display italic pr-0.5">
              <span
                className={`${
                  compactHud ? 'text-[14px]' : 'text-[16px] sm:text-[18px]'
                } font-bold tracking-wider ${
                  fps >= 50 ? 'text-[#e4fbff]' : fps >= 30 ? 'text-[#fef08a]' : 'text-[#fca5a5]'
                }`}
                style={{
                  fontVariantNumeric: 'tabular-nums',
                  textShadow:
                    fps >= 50
                      ? '0 0 10px rgba(34, 211, 238, 0.78), 0 0 2px rgba(255, 255, 255, 0.9)'
                      : fps >= 30
                        ? '0 0 10px rgba(250, 204, 21, 0.72), 0 0 2px rgba(255, 255, 255, 0.75)'
                        : '0 0 10px rgba(248, 113, 113, 0.78), 0 0 2px rgba(255, 255, 255, 0.75)',
                }}
              >
                {fps}
              </span>
              <span
                className={`${
                  compactHud ? 'text-[11px]' : 'text-[12px] sm:text-[13px]'
                } font-semibold tracking-wider text-zinc-100/95`}
              >
                FPS
              </span>
            </div>
          )}
        </div>
      )}

      {/* Center Stylized Translucent Floating Start / Finish Banners */}
      {loaded && !paused && !telemetry.raceFinished && (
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

      {loaded && !paused && telemetry.raceFinished && (
        <RaceFinishBanner
          isVictory={telemetry.isVictory}
          position={telemetry.position}
          totalRaceMs={telemetry.totalRaceMs}
          bestLapMs={telemetry.bestLapMs}
          standings={telemetry.standings}
          onRestart={handleRestartRace}
          compact={compactHud}
        />
      )}

      {/* Bottom-Left AAA Translucent Chamfered Steering Arrows */}
      {loaded && !paused && !telemetry.raceFinished && (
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
      {loaded && !paused && !telemetry.raceFinished && !tuningOpen && !npcOpen && (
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
            nitro={telemetry.nitro}
            nitroActive={telemetry.nitroActive}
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
              nitroLevel={telemetry.nitro}
              nitroActive={telemetry.nitroActive}
              onNitroChange={handleNitroChange}
              compact={compactHud}
            />
          </div>
        </div>
      )}

      {/* Handling / Driving Tuning Panel (Toggled via E or Top-Right Button) */}
      {loaded && !paused && tuningOpen && (
        <HandlingTuningPanel
          tuning={handlingTuning}
          driveMode={flags.driveMode}
          transmissionMode={flags.transmissionMode}
          steeringMode={steeringMode}
          onChangeTuning={updateHandlingTuning}
          onResetTuning={resetHandlingTuning}
          onChangeDriveMode={(driveMode: DriveMode) => updateFlags({ driveMode })}
          onChangeTransmissionMode={(transmissionMode: TransmissionMode) =>
            updateFlags({ transmissionMode })
          }
          onChangeSteeringMode={handleChangeSteeringMode}
          onClose={() => setTuningOpen(false)}
        />
      )}

      {/* NPC Tuning Panel (Toggled via Q or Top-Right Button) */}
      {loaded && !paused && npcOpen && (
        <NpcTuningPanel
          tuning={npcTuning}
          initialOffsetLeft={tuningOpen}
          onChangeTuning={updateNpcTuning}
          onResetTuning={resetNpcTuning}
          onRespawnNpcs={handleRespawnNpcs}
          onClose={() => setNpcOpen(false)}
        />
      )}

      {/* Minimalist Glassmorphism Pause Modal (only visible when paused) */}
      {loaded && paused && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-xs rounded-2xl border border-white/30 bg-white/12 backdrop-blur-xl p-6 text-center shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
            <h2 className="font-display text-xl font-bold italic tracking-wider text-white">
              PAUSADO
            </h2>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleTogglePause}
                className="w-full rounded-xl border border-white/40 bg-white/20 hover:bg-white/30 py-2.5 font-display text-sm font-bold tracking-wider text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white" />
                <span>RETOMAR</span>
              </button>
              <button
                type="button"
                onClick={handleRestartRace}
                className="w-full rounded-xl border border-white/25 bg-black/30 hover:bg-black/45 py-2.5 font-display text-sm font-semibold tracking-wider text-zinc-100 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>REINICIAR</span>
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={showFps}
                onClick={handleToggleFps}
                className="w-full rounded-xl border border-white/25 bg-black/30 hover:bg-black/45 px-4 py-2.5 font-display text-sm font-semibold tracking-wider text-zinc-100 flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-cyan-300" />
                  <span>MEDIDOR FPS</span>
                </span>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                    showFps
                      ? 'border-cyan-200/70 bg-cyan-400/75 shadow-[0_0_10px_rgba(34,211,238,0.55)]'
                      : 'border-white/25 bg-white/15'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                      showFps ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>
              <div className="rounded-xl border border-white/20 bg-black/30 p-2.5 text-left space-y-2">
                <div>
                  <div className="text-[10px] font-display font-bold uppercase tracking-wider text-white/70 mb-1">
                    Controle na Tela
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        ['arrows', 'Setas'],
                        ['wheel', 'Volante'],
                        ['slider', 'Barra'],
                        ['gyro', 'Giro'],
                      ] as const
                    ).map(([mode, label]) => {
                      const active = steeringMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => handleChangeSteeringMode(mode)}
                          className={`h-7 rounded-lg font-display text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                            active
                              ? 'bg-cyan-400/35 border border-cyan-300 text-white'
                              : 'border border-white/10 bg-white/5 text-white/70 hover:text-white hover:bg-white/15'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-display font-bold uppercase tracking-wider text-white/70 mb-1">
                    Modo de Condução (M)
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['normal', 'sport', 'drift'] as const).map((mode) => {
                      const active = flags.driveMode === mode;
                      const label = mode === 'normal' ? 'Normal' : mode === 'sport' ? 'Sport' : 'Drift';
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => updateFlags({ driveMode: mode })}
                          className={`h-7 rounded-lg font-display text-[10.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                            active
                              ? 'bg-white/30 border border-white text-white'
                              : 'border border-white/10 bg-white/5 text-white/70 hover:text-white hover:bg-white/15'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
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
