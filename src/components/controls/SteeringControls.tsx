import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Smartphone } from 'lucide-react';


interface SteeringWheelProps {
  steerDeg: number;
  onSteerChange: (value: number) => void;
  onHorn?: () => void;
  compact?: boolean;
}

export function SteeringWheelControl({
  steerDeg,
  onSteerChange,
  onHorn,
  compact = false,
}: SteeringWheelProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dragSteer, setDragSteer] = useState(0);
  const [hornPressed, setHornPressed] = useState(false);

  // Progressive visual steering wheel rotation synchronized with front wheel angle
  const visualAngle = dragging ? -dragSteer * 380 : -steerDeg * 13.1;

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const dx = clientX - cx;
    const normalized = Math.max(-1, Math.min(1, -dx / (rect.width * 0.58)));
    void clientY;
    setDragSteer(normalized);
    onSteerChange(normalized);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // If user clicked the center horn button, do not capture wheel drag
    const target = e.target as HTMLElement;
    if (target.closest('.horn-button')) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    setDragSteer(0);
    onSteerChange(0);
  };

  const handleHornClick = (e: React.PointerEvent) => {
    e.stopPropagation();
    setHornPressed(true);
    onHorn?.();
    setTimeout(() => setHornPressed(false), 380);
  };

  return (
    <div className="select-none touch-none flex flex-col items-center">
      <div
        ref={wheelRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        role="slider"
        aria-label="Volante Muscle Car"
        aria-valuemin={-29}
        aria-valuemax={29}
        aria-valuenow={steerDeg}
        title="Arraste para esterçar · Clique no centro R/T para buzinar"
        className={`relative cursor-grab active:cursor-grabbing drop-shadow-[0_14px_28px_rgba(0,0,0,0.85)] ${
          compact ? 'w-[134px] h-[134px]' : 'w-[180px] h-[180px] sm:w-[200px] sm:h-[200px]'
        }`}
      >
        <svg
          viewBox="0 0 200 200"
          className="w-full h-full will-change-transform"
          style={{
            transform: `rotate(${visualAngle.toFixed(1)}deg)`,
            transition: dragging ? 'none' : 'transform 60ms linear',
          }}
        >
          <defs>
            <radialGradient id="walnutRim" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#5d2812" />
              <stop offset="68%" stopColor="#3d180b" />
              <stop offset="88%" stopColor="#220d06" />
              <stop offset="100%" stopColor="#4f210e" />
            </radialGradient>
            <linearGradient id="walnutHighlight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(255,180,120,0.35)" />
              <stop offset="50%" stopColor="rgba(255,180,120,0.02)" />
              <stop offset="100%" stopColor="rgba(0,0,0,0.5)" />
            </linearGradient>
            <linearGradient id="chromeSpoke" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f3f4f6" />
              <stop offset="42%" stopColor="#cbd5e1" />
              <stop offset="52%" stopColor="#94a3b8" />
              <stop offset="100%" stopColor="#e2e8f0" />
            </linearGradient>
            <radialGradient id="hornBezel" cx="40%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#333842" />
              <stop offset="70%" stopColor="#181a20" />
              <stop offset="100%" stopColor="#0b0c10" />
            </radialGradient>
            <radialGradient id="hornCenter" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#c5221f" />
              <stop offset="60%" stopColor="#871311" />
              <stop offset="100%" stopColor="#4a0807" />
            </radialGradient>
            <filter id="wheelShadow" x="-15%" y="-15%" width="130%" height="130%">
              <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#000" floodOpacity="0.75" />
            </filter>
          </defs>

          {/* Cast Drop Shadow */}
          <circle cx="100" cy="104" r="85" fill="none" stroke="rgba(0,0,0,0.4)" strokeWidth="16" />

          {/* Outer Walnut Woodgrain Rim */}
          <circle
            cx="100"
            cy="100"
            r="84"
            fill="none"
            stroke="url(#walnutRim)"
            strokeWidth="18"
            filter="url(#wheelShadow)"
          />
          {/* Gloss Sheen Over Rim */}
          <circle
            cx="100"
            cy="100"
            r="84"
            fill="none"
            stroke="url(#walnutHighlight)"
            strokeWidth="18"
          />
          {/* Inner Chrome Trim Bead */}
          <circle
            cx="100"
            cy="100"
            r="75"
            fill="none"
            stroke="rgba(255,255,255,0.4)"
            strokeWidth="1.6"
          />
          {/* Outer Rim Chrome Edge */}
          <circle
            cx="100"
            cy="100"
            r="92.5"
            fill="none"
            stroke="rgba(255,255,255,0.18)"
            strokeWidth="1"
          />

          {/* Top Center Red Leather Sight Ring */}
          <rect x="97" y="8" width="6" height="16" rx="2" fill="#ef4444" />
          <line x1="97" y1="12" x2="103" y2="12" stroke="#fff" strokeWidth="0.8" opacity="0.6" />

          {/* 3 Brushed Stainless Steel Slotted Muscle Spokes */}
          {/* Left Spoke */}
          <path d="M 24 94 L 84 93 L 84 107 L 24 106 Z" fill="url(#chromeSpoke)" />
          <line x1="24" y1="94" x2="84" y2="93" stroke="rgba(255,255,255,0.7)" strokeWidth="1" />
          <circle cx="44" cy="100" r="3.4" fill="#0f1115" stroke="#fff" strokeWidth="0.6" />
          <circle cx="58" cy="100" r="3.4" fill="#0f1115" stroke="#fff" strokeWidth="0.6" />
          <circle cx="72" cy="100" r="3.0" fill="#0f1115" stroke="#fff" strokeWidth="0.6" />

          {/* Right Spoke */}
          <path d="M 116 93 L 176 94 L 176 106 L 116 107 Z" fill="url(#chromeSpoke)" />
          <line x1="116" y1="93" x2="176" y2="94" stroke="rgba(255,255,255,0.7)" strokeWidth="1" />
          <circle cx="156" cy="100" r="3.4" fill="#0f1115" stroke="#fff" strokeWidth="0.6" />
          <circle cx="142" cy="100" r="3.4" fill="#0f1115" stroke="#fff" strokeWidth="0.6" />
          <circle cx="128" cy="100" r="3.0" fill="#0f1115" stroke="#fff" strokeWidth="0.6" />

          {/* Bottom Spoke */}
          <path d="M 93 116 L 107 116 L 106 176 L 94 176 Z" fill="url(#chromeSpoke)" />
          <line x1="93" y1="116" x2="94" y2="176" stroke="rgba(255,255,255,0.7)" strokeWidth="1" />
          <circle cx="100" cy="138" r="3.4" fill="#0f1115" stroke="#fff" strokeWidth="0.6" />
          <circle cx="100" cy="154" r="3.4" fill="#0f1115" stroke="#fff" strokeWidth="0.6" />

          {/* Center Hub & Clickable Horn Pad */}
          <circle
            cx="100"
            cy="100"
            r="26"
            fill="url(#hornBezel)"
            stroke="url(#chromeSpoke)"
            strokeWidth="3.6"
          />
          <circle
            cx="100"
            cy="100"
            r="23"
            fill="none"
            stroke="rgba(0,0,0,0.8)"
            strokeWidth="1.2"
          />

          {/* Clickable R/T Center Emblem */}
          <g
            className="horn-button cursor-pointer"
            onPointerDown={handleHornClick}
            transform={hornPressed ? 'scale(0.94) translate(6, 6)' : undefined}
          >
            <circle
              cx="100"
              cy="100"
              r="15"
              fill="url(#hornCenter)"
              stroke="#e2e8f0"
              strokeWidth="1.8"
            />
            <text
              x="100"
              y="103.5"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="9.5"
              fontWeight="800"
              fontFamily="Chakra Petch, sans-serif"
              letterSpacing="0.8"
            >
              R/T
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
}

export const ArrowSteeringControl = React.memo(function ArrowSteeringControl({
  steerDeg,
  onSteerChange,
  compact = false,
}: SteeringWheelProps) {
  const [heldDir, setHeldDir] = useState<-1 | 0 | 1>(0);
  const leftActive = heldDir === 1 || steerDeg > 2;
  const rightActive = heldDir === -1 || steerDeg < -2;

  const bindSteerDir = (dir: 1 | -1) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setHeldDir(dir);
      onSteerChange(dir);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setHeldDir(0);
      onSteerChange(0);
    },
    onPointerCancel: () => {
      setHeldDir(0);
      onSteerChange(0);
    },
    onLostPointerCapture: () => {
      setHeldDir(0);
      onSteerChange(0);
    },
  });

  const renderBevelButton = (
    dir: 1 | -1,
    active: boolean,
    label: string,
    title: string,
  ) => (
    <button
      type="button"
      aria-label={label}
      title={title}
      {...bindSteerDir(dir)}
      className={`relative group flex items-center justify-center cursor-pointer transition-transform duration-75 focus:outline-none ${
        compact ? 'w-[68px] h-[54px]' : 'w-[82px] h-[64px] sm:w-[94px] sm:h-[72px]'
      } ${active ? 'scale-95' : 'hover:scale-[1.02]'}`}
    >
      {/* Frosted Glassmorphism Chamfered Hexagonal Fill */}
      <div
        className={`absolute inset-0 transition-colors duration-75 [clip-path:polygon(14%_0%,86%_0%,100%_24%,100%_76%,86%_100%,14%_100%,0%_76%,0%_24%)] ${
          active
            ? 'bg-cyan-400/32 shadow-[0_0_20px_rgba(103,232,249,0.45)]'
            : 'bg-[#0f172a]/52 group-hover:bg-[#1e293b]/68 shadow-[0_8px_24px_rgba(0,0,0,0.34)]'
        }`}
      />
      {/* Thin Luminous Chamfered Border */}
      <svg
        viewBox="0 0 100 76"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
      >
        <polygon
          points="14,1.2 86,1.2 98.8,18.2 98.8,57.8 86,74.8 14,74.8 1.2,57.8 1.2,18.2"
          fill="none"
          stroke={active ? 'rgba(165,243,252,0.95)' : 'rgba(255,255,255,0.62)'}
          strokeWidth={active ? '2.2' : '1.6'}
          strokeLinejoin="round"
        />
      </svg>
      {dir === 1 ? (
        <ChevronLeft
          className={`relative z-10 ${
            compact ? 'w-7 h-7' : 'w-8 h-8 sm:w-9 sm:h-9'
          } text-white`}
          strokeWidth={2.4}
        />
      ) : (
        <ChevronRight
          className={`relative z-10 ${
            compact ? 'w-7 h-7' : 'w-8 h-8 sm:w-9 sm:h-9'
          } text-white`}
          strokeWidth={2.4}
        />
      )}
    </button>
  );

  return (
    <div className={`select-none touch-none flex items-center ${compact ? 'gap-2' : 'gap-2.5 sm:gap-3.5'}`}>
      {renderBevelButton(1, leftActive, 'Virar à Esquerda', 'Esquerda (A ou ←)')}
      {renderBevelButton(-1, rightActive, 'Virar à Direita', 'Direita (D ou →)')}
    </div>
  );
});

export function SliderSteeringControl({
  steerDeg,
  onSteerChange,
  compact = false,
}: SteeringWheelProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState(0);

  const activeVal = dragging ? dragValue : Math.max(-1, Math.min(1, steerDeg / 29));
  const thumbPct = 50 - activeVal * 38;

  const updateFromPointer = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const rel = (clientX - rect.left) / rect.width;
    const normalized = Math.max(-1, Math.min(1, (0.5 - rel) / 0.42));
    setDragValue(normalized);
    onSteerChange(normalized);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateFromPointer(e.clientX);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    setDragValue(0);
    onSteerChange(0);
  };

  return (
    <div className="select-none touch-none">
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        role="slider"
        aria-label="Barra de Direção"
        aria-valuemin={-29}
        aria-valuemax={29}
        aria-valuenow={steerDeg}
        title="Deslize para esterçar (ou use A / D)"
        className={`relative bg-[#141720]/92 border border-white/15 shadow-[0_12px_26px_rgba(0,0,0,0.7)] flex items-center justify-between cursor-ew-resize ${
          compact ? 'w-[180px] h-14 rounded-2xl px-3' : 'w-[202px] sm:w-[246px] h-[68px] rounded-2xl px-4'
        }`}
      >
        <ChevronLeft className={`${compact ? 'w-5 h-5' : 'w-6 h-6'} text-zinc-500 pointer-events-none`} />
        <div className="absolute left-1/2 top-2.5 bottom-2.5 w-px -translate-x-1/2 bg-white/15 pointer-events-none" />
        <ChevronRight className={`${compact ? 'w-5 h-5' : 'w-6 h-6'} text-zinc-500 pointer-events-none`} />

        <div
          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 border flex items-center justify-center pointer-events-none shadow-lg ${
            compact ? 'w-10 h-10 rounded-xl' : 'w-12 h-12 rounded-xl'
          } ${
            dragging || Math.abs(activeVal) > 0.08
              ? 'bg-red-600 border-red-300 text-white'
              : 'bg-[#2a303f] border-white/25 text-zinc-100'
          }`}
          style={{ left: `${thumbPct.toFixed(1)}%` }}
        >
          <span className="w-1.5 h-5 rounded-full bg-white/80" />
        </div>
      </div>
    </div>
  );
}

export type GyroPermissionResult = 'granted' | 'denied' | 'needs-permission' | 'unsupported';

export function getInitialGyroPermission(): GyroPermissionResult {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return 'unsupported';
  }
  const maybeReq = (
    DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
  ).requestPermission;
  return typeof maybeReq === 'function' ? 'needs-permission' : 'granted';
}

export async function requestGyroPermissionIfNeeded(): Promise<GyroPermissionResult> {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return 'unsupported';
  }
  const maybeReq = (
    DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
  ).requestPermission;
  if (typeof maybeReq === 'function') {
    try {
      const res = await maybeReq.call(DeviceOrientationEvent);
      return res === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  return 'granted';
}

function readDeviceTiltSteerDeg(event: DeviceOrientationEvent): number | null {
  const { beta, gamma } = event;
  if (beta === null && gamma === null) return null;

  const angle =
    typeof window.screen?.orientation?.angle === 'number'
      ? window.screen.orientation.angle
      : typeof (window as unknown as { orientation?: number }).orientation === 'number'
        ? ((window as unknown as { orientation: number }).orientation ?? 0)
        : window.innerWidth > window.innerHeight
          ? 90
          : 0;

  const normAngle = ((angle % 360) + 360) % 360;
  if (normAngle === 90) {
    // Landscape left (top of phone on left): tilting left dips beta negative -> +steer
    return beta !== null ? -beta : null;
  }
  if (normAngle === 270) {
    // Landscape right (top of phone on right): tilting left raises beta positive -> +steer
    return beta !== null ? beta : null;
  }
  if (normAngle === 180) {
    return gamma !== null ? gamma : null;
  }
  // Portrait upright (0 deg): tilting left dips gamma negative -> +steer
  return gamma !== null ? -gamma : null;
}

interface GyroSteeringProps {
  steerDeg: number;
  permission: GyroPermissionResult;
  onRequestPermission: () => void;
  onSteerChange: (steer: number) => void;
  onSwitchToSlider: () => void;
  compact?: boolean;
}

export function GyroSteeringControl({
  steerDeg,
  permission,
  onRequestPermission,
  onSteerChange,
  onSwitchToSlider,
  compact = false,
}: GyroSteeringProps) {
  const [sensorActive, setSensorActive] = useState(false);
  const [sensorMissing, setSensorMissing] = useState(false);
  const [rawTiltDeg, setRawTiltDeg] = useState(0);
  const zeroOffsetRef = useRef(0);
  const latestRawRef = useRef(0);
  const smoothedSteerRef = useRef(0);

  useEffect(() => {
    if (permission !== 'granted') {
      setSensorActive(false);
      return;
    }

    let gotSample = false;
    const timeoutId = window.setTimeout(() => {
      if (!gotSample) {
        setSensorMissing(true);
      }
    }, 1200);

    const onOrientation = (e: DeviceOrientationEvent) => {
      const tilt = readDeviceTiltSteerDeg(e);
      if (tilt === null || Number.isNaN(tilt)) return;

      if (!gotSample) {
        gotSample = true;
        setSensorActive(true);
        setSensorMissing(false);
      }

      latestRawRef.current = tilt;
      const adjusted = tilt - zeroOffsetRef.current;
      const deadzone = 2.4;
      const maxTilt = 28.0;
      const absTilt = Math.abs(adjusted);

      let targetSteer = 0;
      if (absTilt > deadzone) {
        const norm = Math.min(1, (absTilt - deadzone) / (maxTilt - deadzone));
        targetSteer = Math.sign(adjusted) * Math.pow(norm, 1.12);
      }

      smoothedSteerRef.current += (targetSteer - smoothedSteerRef.current) * 0.42;
      if (Math.abs(smoothedSteerRef.current) < 0.008 && targetSteer === 0) {
        smoothedSteerRef.current = 0;
      }

      setRawTiltDeg(Math.round(adjusted));
      onSteerChange(smoothedSteerRef.current);
    };

    window.addEventListener('deviceorientation', onOrientation, true);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('deviceorientation', onOrientation, true);
      onSteerChange(0);
    };
  }, [permission, onSteerChange]);

  const handleRecenter = () => {
    zeroOffsetRef.current = latestRawRef.current;
    smoothedSteerRef.current = 0;
    setRawTiltDeg(0);
    onSteerChange(0);
  };

  const activeVal = Math.max(-1, Math.min(1, steerDeg / 29));
  const thumbPct = 50 - activeVal * 38;

  return (
    <div className="select-none touch-none flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleRecenter}
          className="px-2.5 py-1 rounded-lg bg-[#141720]/90 border border-white/15 text-[11px] font-medium text-zinc-200 hover:border-white/30 flex items-center gap-1 cursor-pointer"
          title="Definir inclinação atual como centro"
        >
          <RotateCcw className="w-3 h-3 text-amber-400" />
          <span>Centralizar</span>
        </button>
        <button
          type="button"
          onClick={onSwitchToSlider}
          className="px-2.5 py-1 rounded-lg bg-[#141720]/90 border border-white/15 text-[11px] font-medium text-zinc-300 hover:text-white hover:border-white/30 cursor-pointer"
        >
          Usar Barra
        </button>
      </div>

      {permission === 'needs-permission' ? (
        <button
          type="button"
          onClick={onRequestPermission}
          className={`${
            compact ? 'w-[192px] h-14 text-xs' : 'w-[228px] h-[68px] text-sm'
          } rounded-2xl bg-red-600/90 hover:bg-red-500 border border-red-300/70 text-white font-semibold px-3 shadow-[0_12px_26px_rgba(0,0,0,0.7)] flex items-center justify-center gap-2 cursor-pointer`}
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>Ativar Giroscópio</span>
        </button>
      ) : (
        <div
          className={`relative bg-[#141720]/92 border border-white/15 shadow-[0_12px_26px_rgba(0,0,0,0.7)] flex flex-col justify-center ${
            compact ? 'w-[192px] h-14 rounded-2xl px-3' : 'w-[216px] sm:w-[246px] h-[68px] rounded-2xl px-4'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] font-medium text-zinc-400 mb-1.5">
            <span className="flex items-center gap-1">
              <Smartphone className="w-3 h-3 text-amber-400" />
              {permission === 'denied'
                ? 'Permissão negada'
                : sensorMissing
                  ? 'Sem sensor ativo'
                  : sensorActive
                    ? 'Incline o celular'
                    : 'Aguardando sensor...'}
            </span>
            <span className="font-mono text-zinc-200">
              {rawTiltDeg > 0 ? `+${rawTiltDeg}°` : `${rawTiltDeg}°`}
            </span>
          </div>

          <div className="relative h-3 rounded-full bg-zinc-800/90 border border-white/10">
            <div className="absolute left-1/2 top-0 bottom-0 w-px -translate-x-1/2 bg-white/25" />
            <div
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 rounded-full border shadow transition-[background-color] ${
                Math.abs(activeVal) > 0.08
                  ? 'bg-red-600 border-red-200'
                  : 'bg-zinc-200 border-white'
              }`}
              style={{ left: `${thumbPct.toFixed(1)}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

