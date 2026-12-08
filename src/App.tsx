import { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Video, Volume2, VolumeX } from 'lucide-react';
import {
  ArrowSteeringControl,
  MiniMapRadar,
  PedalsControl,
  RaceHudStrip,
  RaceStartBanner,
} from './components/DrivingControls';
import { CAR_SPECS, type CarControlFlags, type CarTelemetry } from './engine/carMechanics';
import { ChallengerStudioScene, type CameraPreset } from './engine/studioScene';

const CAMERA_ORDER: CameraPreset[] = ['chase', 'hood', 'studio', 'engine', 'suspension'];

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
  const [, setCameraPreset] = useState<CameraPreset>('chase');
  const [audioOn, setAudioOn] = useState(true);
  const [paused, setPaused] = useState(false);
  const [handbrakeHeld, setHandbrakeHeld] = useState(false);
  const [compactHud, setCompactHud] = useState(() =>
    typeof window !== 'undefined'
      ? window.innerWidth < 768 || window.innerHeight <= 560
      : false,
  );

  const [flags, setFlags] = useState<CarControlFlags>({
    hoodOpen: false,
    doorsOpen: false,
    headlightsOn: true,
    xrayMode: false,
    hazardsOn: false,
    transmissionMode: 'auto',
    driveMode: 'normal',
  });

  const updateFlags = useCallback((patch: Partial<CarControlFlags>) => {
    setFlags((prev) => {
      const next = { ...prev, ...patch };
      sceneRef.current?.setFlags(next);
      return next;
    });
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

  const handleToggleAudio = useCallback(() => {
    setAudioOn((prev) => {
      const next = !prev;
      return sceneRef.current?.toggleAudio(next) ?? next;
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

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const studio = new ChallengerStudioScene(container, {
      onLoaded: () => setLoaded(true),
      onError: (msg) => setErrorMsg(msg),
      onTelemetry: (t) => setTelemetry(t),
      onContextLost: (lost) => setContextLost(lost),
    });

    sceneRef.current = studio;

    return () => {
      studio.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      const next = window.innerWidth < 768 || window.innerHeight <= 560;
      setCompactHud((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Escape' && loaded) {
        handleTogglePause();
      } else if (e.code === 'Enter' && loaded && !paused && telemetry.racePhase === 'ready') {
        handleStartRace();
      } else if (e.code === 'KeyC') {
        cycleCamera();
      } else if (e.code === 'KeyL') {
        updateFlags({ headlightsOn: !flags.headlightsOn });
      } else if (e.code === 'KeyF') {
        updateFlags({ hoodOpen: !flags.hoodOpen });
      } else if (e.code === 'KeyX') {
        updateFlags({ xrayMode: !flags.xrayMode });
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
    flags.headlightsOn,
    flags.hoodOpen,
    flags.xrayMode,
    handleHorn,
    handleStartRace,
    handleTogglePause,
    loaded,
    paused,
    telemetry.racePhase,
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
            playerColor={CAR_SPECS.challenger.standingsColor}
            compact={compactHud}
          />
        </div>
      )}

      {/* Top-Right Minimalist Translucent Glassmorphism Circular Buttons */}
      {loaded && (
        <div
          className={`fixed top-0 right-0 z-20 flex items-center ${
            compactHud ? 'p-3 gap-2.5' : 'p-4 sm:p-5 gap-3'
          }`}
        >
          <button
            type="button"
            onClick={cycleCamera}
            aria-label="Alternar câmera"
            title="Câmera (C)"
            className={`${
              compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
            } rounded-full border border-white/50 bg-white/15 backdrop-blur-md shadow-[0_4px_16px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.45)] flex items-center justify-center text-white hover:bg-white/25 active:scale-95 transition-all cursor-pointer`}
          >
            <Video
              className={compactHud ? 'w-4 h-4 fill-white' : 'w-5 h-5 fill-white'}
              strokeWidth={1.8}
            />
          </button>

          <button
            type="button"
            onClick={handleToggleAudio}
            aria-label={audioOn ? 'Desativar som' : 'Ativar som'}
            title={audioOn ? 'Som ativado' : 'Som desativado'}
            className={`${
              compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
            } rounded-full border border-white/50 bg-white/15 backdrop-blur-md shadow-[0_4px_16px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.45)] flex items-center justify-center text-white hover:bg-white/25 active:scale-95 transition-all cursor-pointer`}
          >
            {audioOn ? (
              <Volume2 className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
            ) : (
              <VolumeX className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
            )}
          </button>

          <button
            type="button"
            onClick={handleTogglePause}
            aria-label={paused ? 'Retomar corrida' : 'Pausar corrida'}
            title={paused ? 'Retomar (Esc)' : 'Pausar (Esc)'}
            className={`${
              compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
            } rounded-full border border-white/50 bg-white/15 backdrop-blur-md shadow-[0_4px_16px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.45)] flex items-center justify-center text-white hover:bg-white/25 active:scale-95 transition-all cursor-pointer`}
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
      )}

      {/* Center Stylized Translucent Floating Start Banner */}
      {loaded && !paused && (
        <RaceStartBanner
          racePhase={telemetry.racePhase}
          countdownLights={telemetry.countdownLights}
          totalRaceMs={telemetry.totalRaceMs}
          onStartRace={handleStartRace}
          compact={compactHud}
        />
      )}

      {/* Bottom-Left AAA Translucent Chamfered Steering Arrows */}
      {loaded && !paused && (
        <div
          className={`fixed bottom-0 left-0 z-20 ${
            compactHud ? 'p-3' : 'p-4 sm:p-5'
          }`}
        >
          <ArrowSteeringControl
            steerDeg={telemetry.steerDeg}
            onSteerChange={handleSteerChange}
            compact={compactHud}
          />
        </div>
      )}

      {/* Bottom-Right AAA Translucent Drift, Brake & Throttle Pedals */}
      {loaded && !paused && (
        <div
          className={`fixed bottom-0 right-0 z-20 ${
            compactHud ? 'p-3' : 'p-4 sm:p-5'
          }`}
        >
          <PedalsControl
            throttleActive={telemetry.throttle}
            brakeActive={telemetry.brake}
            onThrottleChange={handleThrottleChange}
            onBrakeChange={handleBrakeChange}
            handbrakeActive={handbrakeHeld}
            onHandbrakeChange={handleHandbrakeChange}
            compact={compactHud}
          />
        </div>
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
