import { useCallback, useEffect, useRef, useState } from 'react';
import { PauseModal } from './components/overlay/PauseModal';
import { TopControlsBar } from './components/overlay/TopControlsBar';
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
} from './engine/vehicles/carMechanics';
import {
  DEFAULT_NPC_TUNING,
  normalizeNpcTuning,
  type NpcTuningConfig,
} from './engine/race/npcRacers';
import { ChallengerStudioScene, type CameraPreset } from './engine/scene/studioScene';

const HANDLING_STORAGE_KEY = 'challenger_handling_tuning_v2';
const NPC_STORAGE_KEY = 'challenger_npc_tuning_v7';
const AUDIO_VOLUME_STORAGE_KEY = 'challenger_audio_volume';
const STEERING_MODE_STORAGE_KEY = 'challenger_steering_mode_v1';
const DRIVE_FLAGS_STORAGE_KEY = 'challenger_drive_flags_v1';

const CAMERA_ORDER: CameraPreset[] = ['chase', 'hood', 'studio', 'suspension'];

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

      {/* Top-Right Controls Bar */}
      {loaded && (
        <TopControlsBar
          compactHud={compactHud}
          currentTime={currentTime}
          timePickerOpen={timePickerOpen}
          onToggleTimePicker={() => setTimePickerOpen((prev) => !prev)}
          onSetTime={(hour) => {
            setCurrentTime(hour);
            sceneRef.current?.setTimeOfDay(hour);
          }}
          onAdjustTime={(delta) => {
            sceneRef.current?.adjustTimeOfDay(delta);
            setCurrentTime(sceneRef.current?.getTimeOfDay() ?? 17.5);
          }}
          formatTimeOfDay={formatTimeOfDay}
          selectedCarId={selectedCarId}
          switchingCar={switchingCar}
          carHudVisible={carHudVisible}
          onCycleCar={() => void handleCycleCar()}
          npcOpen={npcOpen}
          onToggleNpc={handleToggleNpc}
          tuningOpen={tuningOpen}
          onToggleTuning={handleToggleTuning}
          onCycleCamera={cycleCamera}
          audioOn={audioOn}
          volume={volume}
          volumeHudVisible={volumeHudVisible}
          onToggleAudio={handleToggleAudio}
          muteBtnRef={muteBtnRef}
          isFullscreen={isFullscreen}
          onToggleFullscreen={() => void handleToggleFullscreen()}
          paused={paused}
          onTogglePause={handleTogglePause}
          showFps={showFps}
          fps={fps}
        />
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
      <PauseModal
        visible={loaded && paused}
        showFps={showFps}
        steeringMode={steeringMode}
        driveMode={flags.driveMode}
        onResume={handleTogglePause}
        onRestart={handleRestartRace}
        onToggleFps={handleToggleFps}
        onChangeSteeringMode={handleChangeSteeringMode}
        onChangeDriveMode={(mode) => updateFlags({ driveMode: mode })}
      />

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
