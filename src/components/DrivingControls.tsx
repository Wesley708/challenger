import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flag,
  Radio,
  RotateCcw,
  Smartphone,
  Trophy,
} from 'lucide-react';
import type {
  DriveMode,
  RaceNpcDot,
  RacePhase,
  RaceStandingEntry,
  TransmissionMode,
} from '../engine/carMechanics';
import { getMiniMapData } from '../engine/mapLayout';

/* -------------------------------------------------------------------------- */
/*                     1970 CHALLENGER R/T STEERING WHEEL                     */
/* -------------------------------------------------------------------------- */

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

/* -------------------------------------------------------------------------- */
/*                     AUTHENTIC HURST PISTOL GRIP SHIFTER                    */
/* -------------------------------------------------------------------------- */

interface HurstShifterProps {
  gearLabel: string;
  onShiftUp: () => void;
  onShiftDown: () => void;
  compact?: boolean;
}

export function HurstShifterControl({
  gearLabel,
  onShiftUp,
  onShiftDown,
  compact = false,
}: HurstShifterProps) {
  const canUp = gearLabel !== '6';
  const canDown = gearLabel !== 'R';
  const [shiftDirection, setShiftDirection] = useState<'up' | 'down' | null>(null);

  const handleUp = () => {
    if (!canUp) return;
    setShiftDirection('up');
    onShiftUp();
    setTimeout(() => setShiftDirection(null), 180);
  };

  const handleDown = () => {
    if (!canDown) return;
    setShiftDirection('down');
    onShiftDown();
    setTimeout(() => setShiftDirection(null), 180);
  };

  return (
    <div
      className={`select-none touch-none flex flex-col items-center bg-[#10131a]/92 border border-white/15 shadow-[0_14px_30px_rgba(0,0,0,0.8)] ${
        compact ? 'rounded-xl p-1.5' : 'rounded-2xl p-2'
      }`}
    >
      {/* Shift Up Tap Zone */}
      <button
        type="button"
        onClick={handleUp}
        disabled={!canUp}
        aria-label="Subir Marcha (+)"
        title="Subir marcha (F)"
        className={`${
          compact ? 'w-10 h-7 rounded-lg' : 'w-12 h-9 rounded-xl'
        } border flex items-center justify-center transition-all cursor-pointer ${
          canUp
            ? 'bg-[#1e2330] border-white/15 text-amber-300 hover:bg-amber-500/25 active:scale-90 active:bg-amber-500'
            : 'bg-zinc-900/60 border-white/5 text-zinc-600 cursor-not-allowed'
        }`}
      >
        <ChevronUp className={compact ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.8} />
      </button>

      {/* 1970 Hurst Pistol Grip Handle Graphic */}
      <div
        className={`relative flex items-center justify-center ${
          compact ? 'my-0.5 w-11 h-12' : 'my-1 w-14 h-16'
        }`}
      >
        <svg
          viewBox="0 0 60 70"
          className="w-full h-full will-change-transform drop-shadow-[0_4px_8px_rgba(0,0,0,0.7)]"
          style={{
            transform:
              shiftDirection === 'up'
                ? 'translateY(-6px) rotate(-6deg)'
                : shiftDirection === 'down'
                  ? 'translateY(6px) rotate(6deg)'
                  : 'none',
            transition: 'transform 90ms ease-out',
          }}
        >
          <defs>
            <linearGradient id="hurstWood" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7a3418" />
              <stop offset="50%" stopColor="#481c0c" />
              <stop offset="100%" stopColor="#6e2d14" />
            </linearGradient>
            <linearGradient id="hurstChrome" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#e5e7eb" />
              <stop offset="50%" stopColor="#9ca3af" />
              <stop offset="100%" stopColor="#ffffff" />
            </linearGradient>
          </defs>

          {/* Stitched Accordion Leather Boot Base */}
          <path
            d="M 12 56 Q 30 50 48 56 L 52 68 L 8 68 Z"
            fill="#14161b"
            stroke="#2e3340"
            strokeWidth="1.5"
          />
          <path d="M 15 62 Q 30 58 45 62" stroke="#4b5563" strokeWidth="0.8" fill="none" />

          {/* Chrome Shifter Stick */}
          <rect x="27" y="24" width="6" height="34" rx="2" fill="url(#hurstChrome)" />

          {/* Woodgrain Pistol Grip Handle */}
          <path
            d="M 22 6 C 22 2, 38 2, 38 6 L 36 26 C 36 29, 24 29, 24 26 Z"
            fill="url(#hurstWood)"
            stroke="#2b1108"
            strokeWidth="1.2"
          />
          {/* Finger Scallops on Left Edge */}
          <circle cx="21" cy="11" r="2.2" fill="#301309" />
          <circle cx="21" cy="17" r="2.2" fill="#301309" />
          <circle cx="21" cy="23" r="2.2" fill="#301309" />

          {/* Top Inset Hurst Badge */}
          <rect x="27" y="5" width="6" height="8" rx="1.5" fill="#e5e7eb" />
          <text
            x="30"
            y="11.5"
            textAnchor="middle"
            fill="#111827"
            fontSize="4.5"
            fontWeight="900"
            fontFamily="sans-serif"
          >
            H
          </text>
        </svg>

        {/* Current Gear Badge */}
        <div
          className={`absolute right-0 top-1/2 -translate-y-1/2 rounded-md bg-[#0a0c10] border border-white/20 flex items-center justify-center ${
            compact ? 'w-5 h-5' : 'w-6 h-6'
          }`}
        >
          <span
            className={`font-display font-bold ${compact ? 'text-[10px]' : 'text-xs'} ${
              gearLabel === 'R'
                ? 'text-red-400'
                : gearLabel === 'N'
                  ? 'text-emerald-400'
                  : 'text-amber-300'
            }`}
          >
            {gearLabel}
          </span>
        </div>
      </div>

      {/* Shift Down Tap Zone */}
      <button
        type="button"
        onClick={handleDown}
        disabled={!canDown}
        aria-label="Reduzir Marcha (−)"
        title="Reduzir marcha (Q)"
        className={`${
          compact ? 'w-10 h-7 rounded-lg' : 'w-12 h-9 rounded-xl'
        } border flex items-center justify-center transition-all cursor-pointer ${
          canDown
            ? 'bg-[#1e2330] border-white/15 text-red-300 hover:bg-red-500/25 active:scale-90 active:bg-red-500'
            : 'bg-zinc-900/60 border-white/5 text-zinc-600 cursor-not-allowed'
        }`}
      >
        <ChevronDown className={compact ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.8} />
      </button>
    </div>
  );
}

export const ManualShiftButtons = HurstShifterControl;

/* -------------------------------------------------------------------------- */
/*                      AUTHENTIC AUTOMOTIVE CAR PEDALS                       */
/* -------------------------------------------------------------------------- */

interface PedalsProps {
  throttleActive: number;
  brakeActive: number;
  onThrottleChange: (value: number) => void;
  onBrakeChange: (value: number) => void;
  handbrakeActive?: boolean;
  onHandbrakeChange?: (active: boolean) => void;
  nitroLevel?: number;
  nitroActive?: boolean;
  onNitroChange?: (active: boolean) => void;
  compact?: boolean;
}

export const PedalsControl = React.memo(function PedalsControl({
  throttleActive,
  brakeActive,
  onThrottleChange,
  onBrakeChange,
  handbrakeActive = false,
  onHandbrakeChange,
  nitroLevel = 1,
  nitroActive = false,
  onNitroChange,
  compact = false,
}: PedalsProps) {
  const [holdingDrift, setHoldingDrift] = useState(false);
  const [holdingNitro, setHoldingNitro] = useState(false);
  const [holdingBrake, setHoldingBrake] = useState(false);
  const [holdingGas, setHoldingGas] = useState(false);
  const lastGasTapMsRef = useRef(0);
  const doubleTapGasNitroRef = useRef(false);

  const isDrifting = handbrakeActive || holdingDrift;
  const isNitroBoost = nitroActive || (holdingNitro && nitroLevel > 0.15);
  const hasNitro = nitroLevel > 0.15 || nitroActive;
  const isBraking = brakeActive > 0.05 || holdingBrake;
  const isGassing = throttleActive > 0.05 || holdingGas;

  useEffect(() => {
    if (doubleTapGasNitroRef.current && nitroLevel <= 0.001) {
      doubleTapGasNitroRef.current = false;
      onNitroChange?.(false);
    }
  }, [nitroLevel, onNitroChange]);

  const cancelDoubleTapNitro = () => {
    if (doubleTapGasNitroRef.current) {
      doubleTapGasNitroRef.current = false;
      if (!holdingNitro) {
        onNitroChange?.(false);
      }
    }
  };

  const bindHold = (
    setHeld: (held: boolean) => void,
    onChange: (v: number) => void,
    onExtraDown?: () => void,
    onExtraUp?: () => void,
  ) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setHeld(true);
      onChange(1);
      onExtraDown?.();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setHeld(false);
      onChange(0);
      onExtraUp?.();
    },
    onPointerCancel: () => {
      setHeld(false);
      onChange(0);
      onExtraUp?.();
    },
    onLostPointerCapture: () => {
      setHeld(false);
      onChange(0);
      onExtraUp?.();
    },
  });

  return (
    <div className={`select-none touch-none flex items-end ${compact ? 'gap-2' : 'gap-2.5 sm:gap-3.5'}`}>
      {/* Stacked NITRO + DRIFT Column (Zero Extra Horizontal Width on Mobile) */}
      {(onNitroChange || onHandbrakeChange) && (
        <div className={`flex flex-col items-center ${compact ? 'gap-1.5' : 'gap-2'}`}>
          {onNitroChange && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                setHoldingNitro(true);
                onNitroChange(true);
              }}
              onPointerUp={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                setHoldingNitro(false);
                onNitroChange(false);
              }}
              onPointerCancel={() => {
                setHoldingNitro(false);
                onNitroChange(false);
              }}
              onLostPointerCapture={() => {
                setHoldingNitro(false);
                onNitroChange(false);
              }}
              aria-label="Ativar Nitro Boost"
              title="Nitro Boost (Shift ou N)"
              className={`touch-none select-none flex flex-col items-center justify-center rounded-2xl border transition-all duration-75 cursor-pointer ${
                compact
                  ? 'w-[50px] h-[48px] gap-0.5 px-1'
                  : 'w-[58px] h-[58px] sm:w-[64px] sm:h-[66px] gap-1 px-1.5'
              } ${
                isNitroBoost
                  ? 'scale-95 bg-cyan-400/40 border-cyan-200 text-white shadow-[0_0_22px_rgba(34,211,238,0.75),inset_0_1px_1px_rgba(255,255,255,0.65)]'
                  : hasNitro
                    ? 'bg-[#0b2538]/68 border-cyan-300/60 text-cyan-50 hover:bg-[#0e344d]/78 shadow-[0_6px_20px_rgba(0,0,0,0.34),0_0_12px_rgba(34,211,238,0.22),inset_0_1px_1px_rgba(255,255,255,0.45)]'
                    : 'bg-[#0f172a]/45 border-white/25 text-white/45 shadow-[0_6px_16px_rgba(0,0,0,0.28)]'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className={compact ? 'w-4 h-4' : 'w-5 h-5'}
                fill="none"
              >
                <path
                  d="M13 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13 2Z"
                  fill="currentColor"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </svg>
              <span
                className={`${
                  compact ? 'text-[7.5px]' : 'text-[8.5px] sm:text-[9.5px]'
                } font-display font-bold tracking-[0.12em] uppercase leading-none`}
              >
                NITRO
              </span>
            </button>
          )}

          {onHandbrakeChange && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                cancelDoubleTapNitro();
                setHoldingDrift(true);
                onHandbrakeChange(true);
              }}
              onPointerUp={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                setHoldingDrift(false);
                onHandbrakeChange(false);
              }}
              onPointerCancel={() => {
                setHoldingDrift(false);
                onHandbrakeChange(false);
              }}
              onLostPointerCapture={() => {
                setHoldingDrift(false);
                onHandbrakeChange(false);
              }}
              aria-label="Freio de Mão Drift"
              title="Freio de Mão Drift (Espaço)"
              className={`touch-none select-none flex flex-col items-center justify-center rounded-2xl border transition-all duration-75 cursor-pointer ${
                compact ? 'w-[50px] h-[58px] gap-1 px-1' : 'w-[58px] h-[68px] sm:w-[64px] sm:h-[74px] gap-1 px-1.5'
              } ${
                isDrifting
                  ? 'scale-95 bg-amber-400/32 border-amber-200/90 text-white shadow-[0_0_18px_rgba(251,191,36,0.48),inset_0_1px_1px_rgba(255,255,255,0.55)]'
                  : 'bg-[#0f172a]/55 border-white/45 text-white hover:bg-[#1e293b]/70 shadow-[0_6px_20px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)]'
              }`}
            >
              {/* Minimalist Drift Tire Skid Icon */}
              <svg
                viewBox="0 0 28 24"
                aria-hidden="true"
                className={compact ? 'w-5 h-4' : 'w-6 h-5'}
                fill="none"
              >
                <path
                  d="M4 19C7.5 15 11.5 12 16.5 11.5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  opacity="0.7"
                />
                <path
                  d="M6.5 21.5C10.5 17 15 14 20.5 13.5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  opacity="0.95"
                />
                <rect
                  x="14"
                  y="3.5"
                  width="10"
                  height="6"
                  rx="2"
                  transform="rotate(-14 14 3.5)"
                  fill="currentColor"
                />
              </svg>
              <span
                className={`${
                  compact ? 'text-[8px]' : 'text-[9px] sm:text-[10px]'
                } font-display font-bold tracking-[0.12em] uppercase text-white/95 leading-none`}
              >
                DRIFT
              </span>
            </button>
          )}
        </div>
      )}

      {/* Medium Translucent FREIO Pedal */}
      <button
        type="button"
        aria-label="Pedal do Freio"
        title="Freio (S ou ↓)"
        {...bindHold(setHoldingBrake, onBrakeChange, cancelDoubleTapNitro)}
        className={`relative flex flex-col items-center justify-between rounded-2xl border transition-all duration-75 cursor-pointer ${
          compact ? 'w-[58px] h-[78px] p-2' : 'w-[68px] h-[90px] sm:w-[76px] sm:h-[100px] p-2.5'
        } ${
          isBraking
            ? 'translate-y-1 scale-[0.95] bg-red-500/32 border-red-200/90 shadow-[0_0_20px_rgba(248,113,113,0.48),inset_0_1px_1px_rgba(255,255,255,0.5)]'
            : 'bg-[#0f172a]/55 border-white/45 hover:bg-[#1e293b]/70 shadow-[0_8px_22px_rgba(0,0,0,0.36),inset_0_1px_1px_rgba(255,255,255,0.42)]'
        }`}
      >
        {/* Translucent Horizontal Pedal Grip Bars */}
        <div className={`w-full flex flex-col ${compact ? 'gap-1.5 pt-0.5' : 'gap-1.5 sm:gap-2 pt-0.5'}`}>
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`w-full rounded-full transition-colors ${compact ? 'h-1.5' : 'h-1.5 sm:h-2'} ${
                isBraking
                  ? 'bg-red-100/80 shadow-[0_0_6px_rgba(254,202,202,0.7)]'
                  : 'bg-white/65 shadow-[inset_0_1px_1px_rgba(255,255,255,0.8)]'
              }`}
            />
          ))}
        </div>

        <span
          className={`${
            compact ? 'text-[8.5px]' : 'text-[9.5px] sm:text-[10.5px]'
          } font-display font-bold tracking-[0.12em] uppercase text-white/95 leading-none`}
        >
          FREIO
        </span>
      </button>

      {/* Tall Vertical Translucent ACELERAR Pedal with Metallic Rib Texture */}
      <button
        type="button"
        aria-label="Pedal do Acelerador"
        title="Acelerador (W / ↑ — Toque duplo para Nitro)"
        {...bindHold(
          setHoldingGas,
          onThrottleChange,
          () => {
            const now = performance.now();
            if (now - lastGasTapMsRef.current <= 320 && nitroLevel > 0.15) {
              doubleTapGasNitroRef.current = true;
              onNitroChange?.(true);
            }
            lastGasTapMsRef.current = now;
          },
          cancelDoubleTapNitro,
        )}
        className={`relative flex flex-col items-center justify-between rounded-2xl border transition-all duration-75 cursor-pointer overflow-hidden ${
          compact ? 'w-[56px] h-[112px] p-2' : 'w-[66px] h-[134px] sm:w-[74px] sm:h-[148px] p-2.5'
        } ${
          isGassing
            ? 'translate-y-1.5 scale-[0.95] bg-cyan-300/30 border-cyan-200/95 shadow-[0_0_22px_rgba(103,232,249,0.5),inset_0_1px_1px_rgba(255,255,255,0.6)]'
            : 'bg-[linear-gradient(180deg,rgba(30,41,59,0.62)_0%,rgba(15,23,42,0.52)_55%,rgba(30,41,59,0.58)_100%)] border-white/50 hover:bg-[#1e293b]/72 shadow-[0_10px_26px_rgba(0,0,0,0.38),inset_0_1px_2px_rgba(255,255,255,0.5)]'
        }`}
      >
        {/* Brushed Metallic Diagonal Sheen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.2)_0%,transparent_45%,rgba(255,255,255,0.12)_100%)]"
        />

        {/* Metallic Horizontal Rib Texture (Frisos de Metal) */}
        <div className={`relative z-10 w-full flex flex-col ${compact ? 'gap-1.5 pt-0.5' : 'gap-2 pt-0.5'}`}>
          {(compact ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6, 7]).map((idx) => (
            <div
              key={idx}
              className={`w-full rounded-full bg-gradient-to-r from-white/35 via-white/80 to-white/35 border-b border-white/45 shadow-[0_1px_2px_rgba(0,0,0,0.28)] ${
                compact ? 'h-1.5' : 'h-1.5 sm:h-2'
              }`}
            />
          ))}
        </div>

        <span
          className={`relative z-10 ${
            compact ? 'text-[8px]' : 'text-[9px] sm:text-[10px]'
          } font-display font-bold tracking-[0.09em] uppercase text-white/95 leading-none`}
        >
          ACELERAR
        </span>
      </button>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*               AAA SEGMENTED-LED ARC TACHOMETER & SPEEDOMETER               */
/* -------------------------------------------------------------------------- */

const TACH_SEGMENT_COUNT = 26;
const TACH_START_DEG = -114;
const TACH_END_DEG = 114;
const TACH_MAX_RPM = 6500;

interface ArcSegmentDef {
  index: number;
  path: string;
  litColor: string;
  unlitColor: string;
  isRedline: boolean;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildWedgeSegmentPath(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startDeg: number,
  endDeg: number,
): string {
  const outerStart = polarToCartesian(cx, cy, rOut, startDeg);
  const outerEnd = polarToCartesian(cx, cy, rOut, endDeg);
  const innerEnd = polarToCartesian(cx, cy, rIn, endDeg);
  const innerStart = polarToCartesian(cx, cy, rIn, startDeg);
  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 0 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 0 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function buildTachArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function getTachSegmentColor(index: number): string {
  // Smooth AAA progression: Cyan -> Ice-White -> Amber -> Rev-Limiter Red
  if (index <= 8) return '#22d3ee';
  if (index <= 12) return '#a5f3fc';
  if (index <= 16) return '#f8fafc';
  if (index <= 19) return '#fbbf24';
  if (index <= 22) return '#f97316';
  return '#ef4444';
}

function formatGearOrdinal(gear: number, gearLabel: string): { main: string; suffix: string } {
  if (gear < 0 || gearLabel === 'R') return { main: 'R', suffix: '' };
  if (gear === 0 || gearLabel === 'N') return { main: 'N', suffix: '' };
  const clampedGear = Math.max(1, Math.min(9, Math.round(gear)));
  const suffix =
    clampedGear === 1 ? 'ST' : clampedGear === 2 ? 'ND' : clampedGear === 3 ? 'RD' : 'TH';
  return { main: String(clampedGear), suffix };
}

export interface ArcTachometerHudProps {
  speedKmh: number;
  rpm: number;
  gear: number;
  gearLabel: string;
  throttle?: number;
  nitro?: number;
  nitroActive?: boolean;
  driveMode?: DriveMode;
  transmissionMode?: TransmissionMode;
  onCycleDriveMode?: () => void;
  compact?: boolean;
}

export const ArcTachometerHud = React.memo(function ArcTachometerHud({
  speedKmh,
  rpm,
  gear,
  gearLabel,
  throttle: _throttle = 0,
  nitro = 1,
  nitroActive = false,
  driveMode = 'normal',
  transmissionMode = 'auto',
  onCycleDriveMode,
  compact = false,
}: ArcTachometerHudProps) {
  const uid = useId().replace(/:/g, '');

  const segments = useMemo<ArcSegmentDef[]>(() => {
    const cx = 120;
    const cy = 96;
    const totalSpan = TACH_END_DEG - TACH_START_DEG;
    const slotSpan = totalSpan / TACH_SEGMENT_COUNT;
    const segSpan = slotSpan * 0.72;
    const gapHalf = (slotSpan - segSpan) * 0.5;

    const list: ArcSegmentDef[] = [];
    for (let i = 0; i < TACH_SEGMENT_COUNT; i++) {
      const startDeg = TACH_START_DEG + i * slotSpan + gapHalf;
      const endDeg = startDeg + segSpan;
      const isRedline = i >= 20;
      const rIn = isRedline ? 71 : 72;
      const rOut = isRedline ? 88 : 85.5;
      list.push({
        index: i,
        path: buildWedgeSegmentPath(cx, cy, rIn, rOut, startDeg, endDeg),
        litColor: getTachSegmentColor(i),
        unlitColor: isRedline ? 'rgba(239, 68, 68, 0.24)' : 'rgba(255, 255, 255, 0.14)',
        isRedline,
      });
    }
    return list;
  }, []);

  const innerRailPath = useMemo(() => buildTachArcPath(120, 96, 65.5, TACH_START_DEG, TACH_END_DEG), []);
  const redlineRailPath = useMemo(
    () => buildTachArcPath(120, 96, 65.5, TACH_START_DEG + (20 / TACH_SEGMENT_COUNT) * (TACH_END_DEG - TACH_START_DEG), TACH_END_DEG),
    [],
  );

  const clampedRpm = Math.max(0, Math.min(TACH_MAX_RPM, rpm));
  const rpmRatio = clampedRpm / TACH_MAX_RPM;
  const litCount = Math.max(1, Math.round(rpmRatio * TACH_SEGMENT_COUNT));
  const isShiftZone = clampedRpm >= 5200;
  const isRevLimiter = clampedRpm >= 5900;

  const roundedSpeed = Math.min(999, Math.max(0, Math.round(speedKmh)));
  const speedDigits = String(roundedSpeed).padStart(3, '0').split('');
  const firstNonZeroIdx = roundedSpeed === 0 ? 2 : speedDigits.findIndex((d) => d !== '0');

  const gearDisplay = formatGearOrdinal(gear, gearLabel);

  return (
    <div
      aria-label={`Velocímetro ${roundedSpeed} km/h, ${Math.round(clampedRpm)} RPM`}
      className={`pointer-events-none select-none flex flex-col items-center ${
        compact ? 'w-[180px]' : 'w-[228px] sm:w-[242px]'
      }`}
    >
      {/* Curved Segmented-LED Arc + Centered Gear & Digital Speed */}
      <div className="relative w-full">
        <svg viewBox="0 0 240 132" className="block w-full h-auto overflow-visible">
          <defs>
            <radialGradient id={`tachMist_${uid}`} cx="50%" cy="62%" r="48%">
              <stop offset="0%" stopColor="rgba(6, 11, 20, 0.44)" />
              <stop offset="68%" stopColor="rgba(6, 11, 20, 0.16)" />
              <stop offset="100%" stopColor="rgba(6, 11, 20, 0)" />
            </radialGradient>
          </defs>

          {/* Subtle translucent backdrop mist for legibility over bright sky/asphalt */}
          <ellipse cx="120" cy="84" rx="92" ry="62" fill={`url(#tachMist_${uid})`} />

          {/* Inner Luminous Hairline Arc & Redline Accent */}
          <path
            d={innerRailPath}
            fill="none"
            stroke="rgba(255, 255, 255, 0.24)"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
          <path
            d={redlineRailPath}
            fill="none"
            stroke={isRevLimiter ? 'rgba(248, 113, 113, 0.95)' : 'rgba(239, 68, 68, 0.65)'}
            strokeWidth="1.8"
            strokeLinecap="round"
          />

          {/* Fixed 26 LED Segment Wedges (avoids per-frame DOM add/remove & SVG Gaussian filter overhead) */}
          {segments.map((seg) => {
            const isLit = seg.index < litCount;
            return (
              <path
                key={seg.index}
                d={seg.path}
                fill={isLit ? seg.litColor : seg.unlitColor}
                fillOpacity={isLit ? (seg.index === litCount - 1 ? 1 : 0.94) : 1}
                stroke={isLit ? seg.litColor : 'none'}
                strokeWidth={isLit ? 0.9 : 0}
                strokeOpacity={isLit ? 0.36 : 0}
              />
            );
          })}
        </svg>

        {/* Centered Gear Indicator + Large Italic Speedometer inside the Arc */}
        <div className="absolute inset-x-0 bottom-[6%] flex flex-col items-center justify-end leading-none">
          {/* Gear Indicator (1ST, 2ND, 3RD, ..., R, N) */}
          <div
            className={`flex items-start font-display font-bold italic tracking-tight transition-colors duration-100 ${
              isRevLimiter
                ? 'text-[#fca5a5]'
                : isShiftZone
                  ? 'text-[#fde047]'
                  : gearDisplay.main === 'R'
                    ? 'text-red-300'
                    : 'text-[#e0f9ff]'
            }`}
            style={{
              textShadow: isRevLimiter
                ? '0 0 12px rgba(239, 68, 68, 0.95), 0 0 3px rgba(255, 255, 255, 0.8)'
                : isShiftZone
                  ? '0 0 10px rgba(251, 191, 36, 0.85), 0 0 2px rgba(255, 255, 255, 0.7)'
                  : '0 0 10px rgba(34, 211, 238, 0.75), 0 0 2px rgba(255, 255, 255, 0.85)',
            }}
          >
            <span className={compact ? 'text-[17px]' : 'text-[21px] sm:text-[23px]'}>
              {gearDisplay.main}
            </span>
            {gearDisplay.suffix && (
              <span
                className={`${
                  compact ? 'text-[9px] mt-[2px]' : 'text-[10.5px] sm:text-[11px] mt-[3px]'
                } ml-[1px] tracking-normal`}
              >
                {gearDisplay.suffix}
              </span>
            )}
          </div>

          {/* Large Digital Speed Readout (000 KM/H) */}
          <div className="mt-0.5 flex items-baseline gap-1">
            <span
              className={`${
                compact ? 'text-[34px]' : 'text-[44px] sm:text-[48px]'
              } font-display font-extrabold italic leading-[0.88] tracking-[-0.02em]`}
              style={{
                fontVariantNumeric: 'tabular-nums',
                textShadow: isRevLimiter
                  ? '0 0 16px rgba(239, 68, 68, 0.48), 0 2px 10px rgba(0, 0, 0, 0.92)'
                  : '0 0 14px rgba(103, 232, 249, 0.36), 0 2px 10px rgba(0, 0, 0, 0.92)',
              }}
            >
              {speedDigits.map((digit, idx) => (
                <span
                  key={idx}
                  className={idx < firstNonZeroIdx ? 'text-white/45' : 'text-white'}
                >
                  {digit}
                </span>
              ))}
            </span>
            <span
              className={`${
                compact ? 'text-[9px]' : 'text-[10.5px] sm:text-[11px]'
              } font-display font-bold italic tracking-[0.14em] text-cyan-100/95 uppercase`}
            >
              KM/H
            </span>
          </div>
        </div>
      </div>

      {/* Drive & Transmission Mode Indicator (Click or press M to cycle Normal / Sport / Drift) */}
      <button
        type="button"
        onClick={onCycleDriveMode}
        title="Alternar modo de condução (M): Normal / Sport / Drift"
        className={`pointer-events-auto mt-0.5 flex items-center gap-1.5 font-display font-bold italic tracking-[0.14em] uppercase transition-colors cursor-pointer bg-transparent border-0 px-1 py-0.5 ${
          compact ? 'text-[8.5px]' : 'text-[9.5px]'
        }`}
        style={{ textShadow: '0 1px 5px rgba(0, 0, 0, 0.92)' }}
      >
        <span className="text-white/65">{transmissionMode === 'manual' ? 'MAN' : 'AUTO'}</span>
        <span className="text-white/35">·</span>
        <span
          className={
            driveMode === 'drift'
              ? 'text-red-400'
              : driveMode === 'sport'
                ? 'text-amber-300'
                : 'text-cyan-300'
          }
        >
          {driveMode.toUpperCase()}
        </span>
      </button>

      {/* Functional NITRO Boost Bar */}
      <div
        className={`mt-0.5 flex items-center gap-2 ${
          compact ? 'w-[144px]' : 'w-[178px] sm:w-[190px]'
        }`}
      >
        <span
          className={`${
            compact ? 'text-[8.5px]' : 'text-[9.5px]'
          } font-display font-extrabold italic tracking-[0.16em] uppercase shrink-0 transition-colors ${
            nitroActive
              ? 'text-cyan-200'
              : nitro > 0.15
                ? 'text-sky-200/95'
                : 'text-white/45'
          }`}
          style={{
            textShadow: nitroActive
              ? '0 0 10px rgba(34, 211, 238, 0.95)'
              : '0 1px 4px rgba(0, 0, 0, 0.85)',
          }}
        >
          NITRO
        </span>
        <div
          className={`relative flex-1 overflow-hidden rounded-full border transition-all ${
            compact ? 'h-2' : 'h-2.5'
          } ${
            nitroActive
              ? 'border-cyan-200/90 bg-slate-950/65 shadow-[0_0_14px_rgba(34,211,238,0.72)]'
              : 'border-white/30 bg-slate-950/55 shadow-[inset_0_1px_2px_rgba(0,0,0,0.6)]'
          }`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-75 ${
              nitroActive
                ? 'bg-gradient-to-r from-sky-300 via-cyan-300 to-white shadow-[0_0_12px_rgba(125,211,252,0.95)]'
                : 'bg-gradient-to-r from-blue-500 via-sky-400 to-cyan-300'
            }`}
            style={{ width: `${(Math.max(0, Math.min(1, nitro)) * 100).toFixed(1)}%` }}
          />
        </div>
      </div>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*            AUTHENTIC AUTOMOTIVE DUAL ANALOG INSTRUMENT CLUSTER            */
/* -------------------------------------------------------------------------- */

export interface SpeedClusterProps {
  speedKmh: number;
  rpm: number;
  gearLabel: string;
  transmissionMode?: TransmissionMode;
  driveMode?: DriveMode;
  isBraking?: boolean;
  throttle?: number;
  brake?: number;
  headlightsOn?: boolean;
  hazardsOn?: boolean;
  handbrake?: boolean;
  compact?: boolean;
  onHorn?: () => void;
  onToggleHazards?: () => void;
}

export function CarInstrumentCluster({
  speedKmh,
  rpm,
  gearLabel,
  transmissionMode = 'auto',
  driveMode = 'normal',
  isBraking = false,
  throttle = 0,
  headlightsOn = true,
  hazardsOn = false,
  handbrake = false,
  compact = false,
}: SpeedClusterProps) {
  const uid = useId().replace(/:/g, '');
  const [blinkOn, setBlinkOn] = useState(false);

  useEffect(() => {
    if (!hazardsOn) {
      setBlinkOn(false);
      return;
    }
    const timer = setInterval(() => {
      setBlinkOn((v) => !v);
    }, 380);
    return () => clearInterval(timer);
  }, [hazardsOn]);

  // Tachometer Needle Angle: 0 to 7000 RPM mapped from -130 deg to +125 deg (255 deg sweep)
  const rpmClamp = Math.min(7000, Math.max(0, rpm));
  const rpmRatio = rpmClamp / 7000;
  const rpmAngle = -130 + rpmRatio * 255;
  const isShiftWarning = rpm > 5600;

  // Speedometer Needle Angle: 0 to 240 km/h mapped from -125 deg to +125 deg (250 deg sweep)
  const speedClamp = Math.min(240, Math.max(0, speedKmh));
  const speedRatio = speedClamp / 240;
  const speedAngle = -125 + speedRatio * 250;

  // Outer NFSU2 curved throttle/boost arc fill (driven by throttle + high-RPM load)
  const boostLoad = Math.min(1, Math.max(throttle * 0.85, (rpmClamp - 840) / 5800));

  // Helper to compute SVG arc path (angles in degrees where 0 = 12 o'clock, clockwise)
  const describeArc = (cx: number, cy: number, r: number, startDeg: number, endDeg: number) => {
    const startRad = ((startDeg - 90) * Math.PI) / 180;
    const endRad = ((endDeg - 90) * Math.PI) / 180;
    const x1 = cx + r * Math.cos(startRad);
    const y1 = cy + r * Math.sin(startRad);
    const x2 = cx + r * Math.cos(endRad);
    const y2 = cy + r * Math.sin(endRad);
    const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
    const sweep = endDeg >= startDeg ? 1 : 0;
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${x2.toFixed(2)} ${y2.toFixed(2)}`;
  };

  // Main Tachometer Ticks (0..7 major + 0.5 minor)
  const tachTicks = useMemo(() => {
    const list = [];
    for (let i = 0; i <= 14; i++) {
      const val = i * 0.5;
      const isMajor = i % 2 === 0;
      const angle = -130 + (val / 7) * 255;
      const rad = ((angle - 90) * Math.PI) / 180;
      const xOuter = 100 + Math.cos(rad) * 76;
      const yOuter = 100 + Math.sin(rad) * 76;
      const xInner = 100 + Math.cos(rad) * (isMajor ? 63 : 69);
      const yInner = 100 + Math.sin(rad) * (isMajor ? 63 : 69);
      const xText = 100 + Math.cos(rad) * 51;
      const yText = 100 + Math.sin(rad) * 51;
      const isRed = val >= 5.5;
      list.push({ val, label: Math.round(val), isMajor, xOuter, yOuter, xInner, yInner, xText, yText, isRed });
    }
    return list;
  }, []);

  // Companion Speedometer Ticks (0..240 km/h)
  const speedTicks = useMemo(() => {
    const list = [];
    for (let i = 0; i <= 12; i++) {
      const val = i * 20;
      const isMajor = i % 2 === 0;
      const angle = -125 + (i / 12) * 250;
      const rad = ((angle - 90) * Math.PI) / 180;
      const xOuter = 80 + Math.cos(rad) * 63;
      const yOuter = 80 + Math.sin(rad) * 63;
      const xInner = 80 + Math.cos(rad) * (isMajor ? 52 : 57);
      const yInner = 80 + Math.sin(rad) * (isMajor ? 52 : 57);
      const xText = 80 + Math.cos(rad) * 41;
      const yText = 80 + Math.sin(rad) * 41;
      list.push({ val, isMajor, xOuter, yOuter, xInner, yInner, xText, yText });
    }
    return list;
  }, []);

  const rpmArcEnd = -130 + Math.max(0.01, rpmRatio) * 255;
  // Boost arc wraps cleanly along the outer-left ring from bottom-left (-142°) up toward top-left (-22°)
  const boostArcStart = -142;
  const boostArcMax = -32;
  const boostArcEnd = boostArcStart + Math.max(0.02, boostLoad) * (boostArcMax - boostArcStart);

  return (
    <div className="pointer-events-none select-none relative flex items-end justify-center">
      {/* PRIMARY NFSU2 TACHOMETER + DIGITAL SPEEDO + CURVED BOOST ARC */}
      <div
        className={`relative z-10 rounded-full shrink-0 shadow-[0_12px_26px_rgba(0,0,0,0.82)] ${
          compact ? 'w-[114px] h-[114px]' : 'w-[148px] h-[148px] lg:w-[164px] lg:h-[164px]'
        }`}
      >
        <svg viewBox="0 0 200 200" className="w-full h-full overflow-visible">
          <defs>
            <radialGradient id={`dialFace_${uid}`} cx="50%" cy="46%" r="54%">
              <stop offset="0%" stopColor="#141c2b" stopOpacity="0.95" />
              <stop offset="68%" stopColor="#080b12" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#04060a" stopOpacity="0.98" />
            </radialGradient>
            <linearGradient id={`cyanRim_${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="50%" stopColor="#0284c7" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
            <linearGradient id={`rpmSweep_${uid}`} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#06b6d4" />
              <stop offset="65%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor={isShiftWarning ? '#ef4444' : '#f59e0b'} />
            </linearGradient>
            <linearGradient id={`boostArc_${uid}`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#0284c7" />
              <stop offset="100%" stopColor="#22d3ee" />
            </linearGradient>
            <linearGradient id={`hubMetal_${uid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#475569" />
              <stop offset="50%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
          </defs>

          {/* Outer Brushed Titanium Bezel & Neon Cyan Ring */}
          <circle
            cx="100"
            cy="100"
            r="90"
            fill={`url(#dialFace_${uid})`}
            stroke={`url(#cyanRim_${uid})`}
            strokeWidth="3.5"
          />
          <circle
            cx="100"
            cy="100"
            r="84"
            fill="none"
            stroke="rgba(56,189,248,0.18)"
            strokeWidth="1.2"
          />

          {/* Outer Left Curved Boost / Throttle Sweep Track (NFSU2 signature arc) */}
          <path
            d={describeArc(100, 100, 96, boostArcStart, boostArcMax)}
            fill="none"
            stroke="rgba(15,23,42,0.85)"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d={describeArc(100, 100, 96, boostArcStart, boostArcEnd)}
            fill="none"
            stroke={`url(#boostArc_${uid})`}
            strokeWidth="4.5"
            strokeLinecap="round"
          />

          {/* Subtle Dynamic RPM Glow Trail */}
          <path
            d={describeArc(100, 100, 70, -130, rpmArcEnd)}
            fill="none"
            stroke={`url(#rpmSweep_${uid})`}
            strokeWidth="8"
            strokeLinecap="butt"
            opacity="0.22"
          />

          {/* Redline Zone Arc (5.5k to 7k RPM) */}
          <path
            d={describeArc(100, 100, 74, 70, 125)}
            fill="none"
            stroke="#ef4444"
            strokeWidth="4.5"
            strokeLinecap="round"
            opacity="0.92"
          />

          {/* Radial Ticks & Scale Numbers */}
          {tachTicks.map((t) => (
            <g key={t.val}>
              <line
                x1={t.xOuter}
                y1={t.yOuter}
                x2={t.xInner}
                y2={t.yInner}
                stroke={t.isRed ? '#ef4444' : t.isMajor ? '#e2e8f0' : '#64748b'}
                strokeWidth={t.isRed ? 2.4 : t.isMajor ? 2 : 1.1}
              />
              {t.isMajor && (
                <text
                  x={t.xText}
                  y={t.yText + 4}
                  textAnchor="middle"
                  fill={t.isRed ? '#f87171' : '#f1f5f9'}
                  fontSize="12"
                  fontWeight="700"
                  fontFamily="Chakra Petch, sans-serif"
                >
                  {t.label}
                </text>
              )}
            </g>
          ))}

          {/* Top RPM x1000 Engraving + Shift Warning LED */}
          <text
            x="100"
            y="64"
            textAnchor="middle"
            fill="#38bdf8"
            fontSize="8.2"
            fontWeight="700"
            fontFamily="Chakra Petch, sans-serif"
            letterSpacing="1"
          >
            RPM ×1000
          </text>
          <circle
            cx="100"
            cy="35"
            r={isShiftWarning ? 3.8 : 2.6}
            fill={isShiftWarning ? '#ef4444' : '#1e293b'}
            stroke={isShiftWarning ? '#fca5a5' : '#334155'}
            strokeWidth="1"
          />

          {/* Micro Tell-Tales inside lower dial (Headlights, Brake, Hazards) */}
          <g transform="translate(100, 123)">
            <text
              x="-24"
              y="0"
              textAnchor="middle"
              fill={headlightsOn ? '#38bdf8' : '#334155'}
              fontSize="8"
              fontWeight="800"
              fontFamily="JetBrains Mono, monospace"
            >
              ≡D
            </text>
            <text
              x="0"
              y="0"
              textAnchor="middle"
              fill={handbrake || isBraking ? '#ef4444' : '#334155'}
              fontSize="7.5"
              fontWeight="800"
              fontFamily="Chakra Petch, sans-serif"
            >
              BRK
            </text>
            <text
              x="24"
              y="0"
              textAnchor="middle"
              fill={hazardsOn && blinkOn ? '#34d399' : '#334155'}
              fontSize="7.5"
              fontWeight="800"
              fontFamily="sans-serif"
            >
              ◀▶
            </text>
          </g>

          {/* Integrated Crisp Digital Speedometer Window (Bottom Center of Tach) */}
          <rect
            x="66"
            y="131"
            width="68"
            height="34"
            rx="6"
            fill="#04070d"
            stroke="rgba(56,189,248,0.35)"
            strokeWidth="1.2"
          />
          <text
            x="100"
            y="153"
            textAnchor="middle"
            fill="#f8fafc"
            fontSize="21"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
            style={{ fontVariantNumeric: 'tabular-nums' }}
          >
            {String(speedKmh).padStart(3, '0')}
          </text>
          <text
            x="100"
            y="162"
            textAnchor="middle"
            fill="#38bdf8"
            fontSize="6.5"
            fontWeight="700"
            fontFamily="Chakra Petch, sans-serif"
            letterSpacing="1.1"
          >
            KM/H
          </text>

          {/* Glowing Neon Orange Racing Needle */}
          <g
            transform={`rotate(${rpmAngle.toFixed(1)}, 100, 100)`}
            style={{
              transition: 'transform 55ms cubic-bezier(0.16, 1, 0.3, 1)',
              willChange: 'transform',
            }}
          >
            <polygon
              points="97.2,104 98.9,25 101.1,25 102.8,104 101.6,118 98.4,118"
              fill={isShiftWarning ? '#ef4444' : '#f97316'}
            />
            <polygon points="99.3,96 99.6,27 100.4,27 100.7,96" fill="#fed7aa" />
          </g>

          {/* Center Machined Hub */}
          <circle
            cx="100"
            cy="100"
            r="14"
            fill={`url(#hubMetal_${uid})`}
            stroke="#38bdf8"
            strokeOpacity="0.45"
            strokeWidth="1.4"
          />
          <circle cx="100" cy="100" r="5" fill="#090d16" />

          {/* NFSU2 Overlapping Circular Gear Satellite Badge (Upper-Right Rim) */}
          <g transform="translate(174, 38)">
            <circle
              cx="0"
              cy="0"
              r="20"
              fill="#070a12"
              stroke={
                gearLabel === 'R'
                  ? '#ef4444'
                  : gearLabel === 'N'
                    ? '#34d399'
                    : isShiftWarning
                      ? '#ef4444'
                      : '#f59e0b'
              }
              strokeWidth="2.6"
            />
            <text
              x="0"
              y="7"
              textAnchor="middle"
              fill={
                gearLabel === 'R'
                  ? '#f87171'
                  : gearLabel === 'N'
                    ? '#34d399'
                    : '#fde68a'
              }
              fontSize="21"
              fontWeight="700"
              fontFamily="Chakra Petch, sans-serif"
            >
              {gearLabel}
            </text>
          </g>
        </svg>
      </div>

      {/* COMPANION NFSU2 ANALOG SPEEDOMETER DIAL (Nested Beside Main Tachometer on Wide & Desktop) */}
      <div
        className={`relative z-0 rounded-full shrink-0 shadow-[0_10px_22px_rgba(0,0,0,0.8)] ${
          compact
            ? 'hidden min-[680px]:block -ml-5 w-[86px] h-[86px]'
            : '-ml-6 w-[112px] h-[112px] lg:w-[124px] lg:h-[124px]'
        }`}
      >
        <svg viewBox="0 0 160 160" className="w-full h-full overflow-visible">
          <defs>
            <radialGradient id={`speedFace_${uid}`} cx="50%" cy="48%" r="54%">
              <stop offset="0%" stopColor="#121826" stopOpacity="0.93" />
              <stop offset="72%" stopColor="#070a11" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#04060a" stopOpacity="0.97" />
            </radialGradient>
          </defs>

          <circle
            cx="80"
            cy="80"
            r="73"
            fill={`url(#speedFace_${uid})`}
            stroke="rgba(56,189,248,0.55)"
            strokeWidth="2.8"
          />
          <circle
            cx="80"
            cy="80"
            r="68"
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />

          {/* Speed Scale Ticks */}
          {speedTicks.map((t) => (
            <g key={t.val}>
              <line
                x1={t.xOuter}
                y1={t.yOuter}
                x2={t.xInner}
                y2={t.yInner}
                stroke={t.val >= 180 ? '#f59e0b' : t.isMajor ? '#e2e8f0' : '#64748b'}
                strokeWidth={t.isMajor ? 2 : 1.1}
              />
              {t.isMajor && (
                <text
                  x={t.xText}
                  y={t.yText + 3.2}
                  textAnchor="middle"
                  fill={t.val >= 180 ? '#fbbf24' : '#cbd5e1'}
                  fontSize={t.val >= 100 ? '8.5' : '9.5'}
                  fontWeight="700"
                  fontFamily="Chakra Petch, sans-serif"
                >
                  {t.val}
                </text>
              )}
            </g>
          ))}

          <text
            x="80"
            y="53"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="7.2"
            fontWeight="700"
            fontFamily="Chakra Petch, sans-serif"
            letterSpacing="0.8"
          >
            KM/H
          </text>

          {/* Subtle Mode Tag Engraved Inside Dial */}
          <text
            x="80"
            y="124"
            textAnchor="middle"
            fill={
              driveMode === 'drift'
                ? '#f87171'
                : driveMode === 'sport'
                  ? '#fbbf24'
                  : '#38bdf8'
            }
            fontSize="7.4"
            fontWeight="700"
            fontFamily="Chakra Petch, sans-serif"
            letterSpacing="0.8"
          >
            {transmissionMode === 'manual' ? 'MAN' : 'AUTO'} · {driveMode.toUpperCase()}
          </text>

          {/* Speedometer Needle */}
          <g
            transform={`rotate(${speedAngle.toFixed(1)}, 80, 80)`}
            style={{
              transition: 'transform 55ms cubic-bezier(0.16, 1, 0.3, 1)',
              willChange: 'transform',
            }}
          >
            <polygon points="77.8,82 79.1,21 80.9,21 82.2,82 81.2,94 78.8,94" fill="#38bdf8" />
            <polygon points="79.5,78 79.7,23 80.3,23 80.5,78" fill="#e0f2fe" />
          </g>

          <circle
            cx="80"
            cy="80"
            r="10.5"
            fill={`url(#hubMetal_${uid})`}
            stroke="rgba(56,189,248,0.45)"
            strokeWidth="1.2"
          />
          <circle cx="80" cy="80" r="3.8" fill="#090d16" />
        </svg>
      </div>
    </div>
  );
}

// Export backward compatible alias
export const SpeedCluster = CarInstrumentCluster;

/* -------------------------------------------------------------------------- */
/*                       FLOATING VECTOR GPS MINIMAP                          */
/* -------------------------------------------------------------------------- */

interface MiniMapProps {
  posX: number;
  posZ: number;
  yawRad: number;
  npcDots?: RaceNpcDot[];
  playerColor?: string;
  compact?: boolean;
}

export const MiniMapRadar = React.memo(function MiniMapRadar({
  posX,
  posZ,
  yawRad,
  npcDots = [],
  playerColor = '#ef4444',
  compact = false,
}: MiniMapProps) {
  const mapData = useMemo(() => getMiniMapData(), []);
  const carSvgX = posX;
  const carSvgY = -posZ;
  const carRotDeg = (yawRad * 180) / Math.PI;

  return (
    <div
      className={`pointer-events-none select-none ${
        compact ? 'w-[100px] h-[116px]' : 'w-[122px] h-[142px] sm:w-[138px] sm:h-[160px]'
      }`}
    >
      <svg viewBox={mapData.viewBox} className="w-full h-full overflow-visible">
        {/* Outer Glowing Semi-Transparent White Vector Circuit Outline */}
        <path
          d={mapData.svgPath}
          fill="none"
          stroke="rgba(255, 255, 255, 0.86)"
          strokeWidth="46"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Inner Translucent Track Ribbon */}
        <path
          d={mapData.svgPath}
          fill="none"
          stroke="rgba(165, 180, 200, 0.44)"
          strokeWidth="24"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Subtle Start / Finish Line Marker */}
        <line
          x1={mapData.finishLine.x1.toFixed(1)}
          y1={mapData.finishLine.y1.toFixed(1)}
          x2={mapData.finishLine.x2.toFixed(1)}
          y2={mapData.finishLine.y2.toFixed(1)}
          stroke="#67e8f9"
          strokeWidth="12"
          strokeLinecap="round"
          opacity="0.92"
        />

        {/* Rival Racers Colored Dots */}
        {npcDots.map((npc) => (
          <circle
            key={npc.id}
            cx={npc.posX.toFixed(1)}
            cy={(-npc.posZ).toFixed(1)}
            r="22"
            fill={npc.colorHex}
            stroke="rgba(255, 255, 255, 0.92)"
            strokeWidth="6"
          />
        ))}

        {/* Player Live Marker */}
        <g transform={`translate(${carSvgX.toFixed(1)}, ${carSvgY.toFixed(1)}) rotate(${carRotDeg.toFixed(1)})`}>
          <polygon
            points="0,-42 28,30 0,14 -28,30"
            fill={playerColor}
            stroke="#ffffff"
            strokeWidth="6"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                               RACE HUD STRIP                               */
/* -------------------------------------------------------------------------- */

export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function getOrdinalSuffix(position: number): string {
  if (position === 1) return 'ST';
  if (position === 2) return 'ND';
  if (position === 3) return 'RD';
  return 'TH';
}

interface RaceHudStripProps {
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  lapTimeMs: number;
  compact?: boolean;
}

export const RaceHudStrip = React.memo(function RaceHudStrip({
  lap,
  totalLaps,
  position,
  totalRacers,
  lapTimeMs,
  compact = false,
}: RaceHudStripProps) {
  return (
    <div className="pointer-events-none select-none flex flex-col items-start">
      {/* Position Block: 3RD + POSIÇÃO /5 */}
      <div className="flex items-end gap-1.5 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
        <div className="flex items-start font-display font-bold italic leading-none tracking-tight text-white">
          <span className={compact ? 'text-[34px]' : 'text-[42px] sm:text-[48px]'}>
            {position}
          </span>
          <span
            className={`${
              compact ? 'text-[14px] mt-1' : 'text-[17px] sm:text-[20px] mt-1.5'
            } ml-0.5 tracking-normal text-white`}
          >
            {getOrdinalSuffix(position)}
          </span>
        </div>

        <div className="flex flex-col justify-end leading-none pb-0.5">
          <span
            className={`${
              compact ? 'text-[9px]' : 'text-[10px] sm:text-[11px]'
            } font-display font-semibold italic tracking-[0.14em] text-zinc-200/95 uppercase`}
          >
            POSIÇÃO
          </span>
          <span
            className={`${
              compact ? 'text-[18px]' : 'text-[22px] sm:text-[25px]'
            } font-display font-bold italic text-white/95 -mt-0.5`}
          >
            /{totalRacers}
          </span>
        </div>
      </div>

      {/* Lap & Real-Time Neon-White/Cyan Elapsed Time */}
      <div className="mt-0.5 flex items-baseline gap-2.5 sm:gap-3 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
        <div className="flex items-baseline gap-1 font-display italic">
          <span
            className={`${
              compact ? 'text-[11px]' : 'text-[12px] sm:text-[13px]'
            } font-semibold tracking-wider text-zinc-100/95`}
          >
            VOLTA
          </span>
          <span
            className={`${
              compact ? 'text-[14px]' : 'text-[16px] sm:text-[18px]'
            } font-bold text-white`}
          >
            {lap}/{totalLaps}
          </span>
        </div>

        <span
          className={`${
            compact ? 'text-[14px]' : 'text-[16px] sm:text-[18px]'
          } font-display font-bold italic tracking-wider text-[#e4fbff]`}
          style={{
            fontVariantNumeric: 'tabular-nums',
            textShadow: '0 0 10px rgba(34, 211, 238, 0.78), 0 0 2px rgba(255, 255, 255, 0.9)',
          }}
        >
          {formatRaceTime(lapTimeMs)}
        </span>
      </div>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     FLOATING TRANSLUCENT START BANNER                      */
/* -------------------------------------------------------------------------- */

interface RaceStartBannerProps {
  racePhase: RacePhase;
  countdownLights: number;
  totalRaceMs: number;
  onStartRace: () => void;
  compact?: boolean;
}

export const RaceStartBanner = React.memo(function RaceStartBanner({
  racePhase,
  countdownLights,
  totalRaceMs,
  onStartRace,
  compact = false,
}: RaceStartBannerProps) {
  if (racePhase === 'racing' && totalRaceMs >= 2100) {
    return null;
  }

  const fadingOut = racePhase === 'racing' && totalRaceMs >= 1500;
  const label =
    racePhase === 'ready'
      ? 'INICIAR LARGADA'
      : racePhase === 'countdown'
        ? 'PREPARE-SE'
        : 'LARGADA! VAI!';

  const bannerRibbon = (
    <div
      className={`relative flex flex-col items-center ${
        compact ? 'w-[min(74vw,380px)]' : 'w-[min(92vw,540px)]'
      }`}
    >
      {/* Top Luminous Golden Hairline */}
      <div className="h-[1.5px] w-full bg-[linear-gradient(90deg,transparent_0%,rgba(253,224,71,0.88)_28%,rgba(255,251,235,0.98)_50%,rgba(253,224,71,0.88)_72%,transparent_100%)] shadow-[0_0_14px_rgba(251,191,36,0.78)]" />

      {/* Translucent Golden Glow Ribbon (No Dark Opaque Box) */}
      <div
        className={`w-full flex flex-col items-center justify-center bg-[linear-gradient(90deg,transparent_0%,rgba(217,119,6,0.22)_16%,rgba(245,158,11,0.40)_50%,rgba(217,119,6,0.22)_84%,transparent_100%)] ${
          compact ? 'py-2 px-6' : 'py-2.5 sm:py-3 px-8'
        }`}
      >
        <div className="relative inline-block font-display font-extrabold italic uppercase tracking-[0.06em] leading-none">
          {/* Glowing Golden Outline & Soft Glow Layer */}
          <span
            aria-hidden="true"
            className={`${
              compact ? 'text-[24px]' : 'text-[28px] sm:text-[38px]'
            } text-[#fff7d6] [-webkit-text-stroke:1.5px_rgba(255,251,235,0.85)] [text-shadow:0_0_18px_rgba(251,191,36,0.95),0_0_34px_rgba(245,158,11,0.72),0_2px_6px_rgba(120,53,15,0.6)]`}
          >
            {label}
          </span>
          {/* Crisp White-to-Gold Gradient Fill */}
          <span
            className={`absolute inset-0 ${
              compact ? 'text-[24px]' : 'text-[28px] sm:text-[38px]'
            } bg-gradient-to-b from-white via-[#fef08a] to-[#f59e0b] bg-clip-text text-transparent`}
          >
            {label}
          </span>
        </div>

        {racePhase === 'ready' && (
          <div className="mt-1 flex items-center gap-1.5 opacity-90 transition-opacity">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping" />
            <span className="text-[10px] sm:text-[11px] font-mono tracking-widest text-amber-200/90 font-semibold uppercase">
              Clique para largar
            </span>
          </div>
        )}

        {racePhase === 'countdown' && (
          <div className="mt-1.5 flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((idx) => {
              const lit = idx <= countdownLights;
              return (
                <span
                  key={idx}
                  className={`rounded-full transition-all duration-150 ${
                    compact ? 'w-2 h-2' : 'w-2.5 h-2.5'
                  } ${
                    lit
                      ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.95),0_0_4px_rgba(255,255,255,0.8)] border border-red-200/80'
                      : 'bg-amber-100/20 border border-amber-200/35'
                  }`}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Luminous Golden Hairline */}
      <div className="h-[1.5px] w-full bg-[linear-gradient(90deg,transparent_0%,rgba(253,224,71,0.88)_28%,rgba(255,251,235,0.98)_50%,rgba(253,224,71,0.88)_72%,transparent_100%)] shadow-[0_0_14px_rgba(251,191,36,0.78)]" />
    </div>
  );

  return (
    <div
      className={`fixed left-1/2 top-[15%] -translate-x-1/2 -translate-y-1/2 z-20 select-none transition-all duration-500 ease-out ${
        fadingOut ? 'opacity-0 scale-105' : 'opacity-100 scale-100'
      } ${racePhase === 'ready' ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      {racePhase === 'ready' ? (
        <button
          type="button"
          onClick={onStartRace}
          aria-label="Iniciar largada da corrida"
          className="group cursor-pointer bg-transparent border-0 p-0 focus:outline-none animate-gentle-pulse hover:brightness-110 active:scale-95 transition-all"
        >
          {bannerRibbon}
        </button>
      ) : (
        bannerRibbon
      )}
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     FLOATING TRANSLUCENT FINISH BANNER                     */
/* -------------------------------------------------------------------------- */

interface RaceFinishBannerProps {
  isVictory: boolean;
  position: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  standings?: RaceStandingEntry[];
  onRestart: () => void;
  compact?: boolean;
}

export const RaceFinishBanner = React.memo(function RaceFinishBanner({
  isVictory,
  position,
  totalRaceMs,
  bestLapMs,
  standings = [],
  onRestart,
  compact = false,
}: RaceFinishBannerProps) {
  const label = isVictory ? 'CHEGADA · VITÓRIA!' : `CHEGADA · ${position}º LUGAR`;
  const podiumEntries = standings.slice(0, 3);
  const tailEntries = standings.slice(3);
  const compactTailPlayer = compact ? tailEntries.filter((entry) => entry.isPlayer) : tailEntries;

  const bannerRibbon = (
    <div
      className={`relative flex flex-col items-center ${
        compact ? 'w-[min(80vw,390px)]' : 'w-[min(92vw,560px)]'
      }`}
    >
      {/* Top Luminous Golden Hairline */}
      <div className="h-[1.5px] w-full bg-[linear-gradient(90deg,transparent_0%,rgba(253,224,71,0.88)_28%,rgba(255,251,235,0.98)_50%,rgba(253,224,71,0.88)_72%,transparent_100%)] shadow-[0_0_14px_rgba(251,191,36,0.78)]" />

      {/* Translucent Golden Glow Ribbon (No Dark Opaque Box) */}
      <div
        className={`w-full flex flex-col items-center justify-center bg-[linear-gradient(90deg,transparent_0%,rgba(217,119,6,0.22)_16%,rgba(245,158,11,0.40)_50%,rgba(217,119,6,0.22)_84%,transparent_100%)] ${
          compact ? 'py-1.5 px-4' : 'py-2 sm:py-2.5 px-8'
        }`}
      >
        <div className="relative inline-block font-display font-extrabold italic uppercase tracking-[0.06em] leading-none whitespace-nowrap">
          <span
            aria-hidden="true"
            className={`${
              compact ? 'text-[20px]' : 'text-[25px] sm:text-[34px]'
            } text-[#fff7d6] [-webkit-text-stroke:1.5px_rgba(255,251,235,0.85)] [text-shadow:0_0_18px_rgba(251,191,36,0.95),0_0_34px_rgba(245,158,11,0.72),0_2px_6px_rgba(120,53,15,0.6)]`}
          >
            {label}
          </span>
          <span
            className={`absolute inset-0 ${
              compact ? 'text-[20px]' : 'text-[25px] sm:text-[34px]'
            } bg-gradient-to-b from-white via-[#fef08a] to-[#f59e0b] bg-clip-text text-transparent`}
          >
            {label}
          </span>
        </div>
      </div>

      {/* Bottom Luminous Golden Hairline */}
      <div className="h-[1.5px] w-full bg-[linear-gradient(90deg,transparent_0%,rgba(253,224,71,0.88)_28%,rgba(255,251,235,0.98)_50%,rgba(253,224,71,0.88)_72%,transparent_100%)] shadow-[0_0_14px_rgba(251,191,36,0.78)]" />
    </div>
  );

  return (
    <>
      <div
        className={`fixed left-1/2 -translate-x-1/2 z-20 select-none pointer-events-none ${
          compact ? 'top-2.5' : 'top-3.5 sm:top-5'
        }`}
      >
        {bannerRibbon}
      </div>

      <div
        className={`fixed left-1/2 -translate-x-1/2 z-20 select-none pointer-events-auto ${
          compact ? 'bottom-2.5 w-[min(92vw,420px)]' : 'bottom-4 sm:bottom-6 w-[min(94vw,480px)]'
        }`}
      >
        <div
          className={`rounded-2xl border border-amber-300/30 bg-[#0b101b]/72 backdrop-blur-md shadow-[0_14px_40px_rgba(0,0,0,0.65)] ${
            compact ? 'p-2.5' : 'p-3.5 sm:p-4'
          }`}
        >
          {/* Podium (1º, 2º, 3º) */}
          {podiumEntries.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5">
              {podiumEntries.map((entry) => {
                const medalBadge =
                  entry.position === 1
                    ? 'text-amber-300 border-amber-400/50 bg-amber-500/18'
                    : entry.position === 2
                      ? 'text-slate-200 border-slate-300/40 bg-slate-300/12'
                      : 'text-orange-300 border-orange-400/40 bg-orange-500/12';
                return (
                  <div
                    key={`${entry.position}-${entry.name}`}
                    className={`rounded-xl border px-2 ${
                      compact ? 'py-1.5' : 'py-2'
                    } flex flex-col gap-0.5 ${
                      entry.isPlayer
                        ? 'border-amber-300/60 bg-amber-500/15'
                        : 'border-white/10 bg-white/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold border ${medalBadge}`}
                      >
                        {entry.position === 1 && <Trophy className="w-2.5 h-2.5" />}
                        {entry.position}º
                      </span>
                      {entry.isPlayer && (
                        <span className="text-[9px] font-bold tracking-wider text-amber-300">
                          VOCÊ
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: entry.colorHex }}
                      />
                      <span className="text-[11px] font-semibold text-white truncate">
                        {entry.name}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {compactTailPlayer.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5">
              {compactTailPlayer.map((entry) => (
                <div
                  key={`${entry.position}-${entry.name}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] ${
                    entry.isPlayer
                      ? 'border-amber-300/50 bg-amber-500/15 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-zinc-300'
                  }`}
                >
                  <span className="font-mono text-zinc-400">{entry.position}º</span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: entry.colorHex }}
                  />
                  <span>{entry.name}</span>
                  {entry.isPlayer && (
                    <span className="text-[9px] font-bold tracking-wider text-amber-300">
                      VOCÊ
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Race Timings */}
          <div className={`${compact ? 'mt-2 gap-1.5' : 'mt-2.5 gap-2'} grid grid-cols-2`}>
            <div
              className={`rounded-xl border border-white/10 bg-white/5 ${
                compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
              } flex items-center justify-between gap-2`}
            >
              <span className="text-[9px] sm:text-[10px] font-semibold tracking-wider text-zinc-300 uppercase">
                Tempo Total
              </span>
              <span className="font-mono text-xs sm:text-sm font-bold text-white tabular-nums">
                {formatRaceTime(totalRaceMs)}
              </span>
            </div>
            <div
              className={`rounded-xl border border-white/10 bg-white/5 ${
                compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
              } flex items-center justify-between gap-2`}
            >
              <span className="text-[9px] sm:text-[10px] font-semibold tracking-wider text-zinc-300 uppercase">
                Melhor Volta
              </span>
              <span className="font-mono text-xs sm:text-sm font-bold text-amber-300 tabular-nums">
                {bestLapMs !== null ? formatRaceTime(bestLapMs) : '--:--.-'}
              </span>
            </div>
          </div>

          {/* Restart CTA */}
          <button
            type="button"
            onClick={onRestart}
            className={`${
              compact ? 'mt-2 py-2 text-xs' : 'mt-2.5 py-2.5 text-sm'
            } w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-red-600 hover:brightness-110 active:scale-[0.99] text-white font-display font-bold uppercase tracking-wider shadow-[0_6px_20px_rgba(245,158,11,0.35)] transition-all cursor-pointer`}
          >
            <RotateCcw className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
            <span>CORRER NOVAMENTE</span>
          </button>
        </div>
      </div>
    </>
  );
});

/* -------------------------------------------------------------------------- */
/*                            RACE FINISH OVERLAY                             */
/* -------------------------------------------------------------------------- */

interface RaceFinishOverlayProps {
  isVictory: boolean;
  position: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  standings: RaceStandingEntry[];
  vehicleName?: string;
  onRestart: () => void;
  onContinue: () => void;
}

export function RaceFinishOverlay({
  isVictory,
  position,
  totalRaceMs,
  bestLapMs,
  standings,
  vehicleName = 'Dodge Challenger R/T 426',
  onRestart,
  onContinue,
}: RaceFinishOverlayProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090b12]/85 p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/20 bg-[#121622] p-6 shadow-[0_24px_60px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-3">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center ${
              isVictory
                ? 'bg-amber-500/20 text-amber-400 border border-amber-400/40'
                : 'bg-red-500/15 text-red-400 border border-red-400/30'
            }`}
          >
            {isVictory ? <Trophy className="w-6 h-6" /> : <Flag className="w-6 h-6" />}
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              {isVictory ? 'VITÓRIA!' : `FIM DE CORRIDA · ${position}º LUGAR`}
            </h2>
            <p className="text-xs text-zinc-400">
              {isVictory
                ? `Você venceu a corrida de 3 voltas no ${vehicleName}!`
                : 'Bandeira quadriculada! Tente novamente para alcançar a liderança.'}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-[#181d2c] border border-white/10 px-3.5 py-2.5">
            <div className="text-[10px] font-semibold tracking-wider text-zinc-400">TEMPO TOTAL</div>
            <div className="mt-0.5 font-mono text-lg font-bold text-white">
              {formatRaceTime(totalRaceMs)}
            </div>
          </div>
          <div className="rounded-xl bg-[#181d2c] border border-white/10 px-3.5 py-2.5">
            <div className="text-[10px] font-semibold tracking-wider text-zinc-400">MELHOR VOLTA</div>
            <div className="mt-0.5 font-mono text-lg font-bold text-amber-300">
              {bestLapMs ? formatRaceTime(bestLapMs) : '--:--.-'}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl bg-[#181d2c] border border-white/10 divide-y divide-white/8">
          {standings.map((entry) => (
            <div
              key={entry.name}
              className={`flex items-center justify-between px-3.5 py-2 text-xs ${
                entry.isPlayer ? 'bg-red-500/10 font-semibold text-white' : 'text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono w-5 text-zinc-400">{entry.position}º</span>
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: entry.colorHex }}
                />
                <span>{entry.name}</span>
              </div>
              {entry.isPlayer && (
                <span className="text-[10px] font-bold tracking-wider text-red-400">VOCÊ</span>
              )}
            </div>
          ))}
        </div>

        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onRestart}
            className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-display font-semibold text-sm py-2.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Correr Novamente</span>
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-zinc-200 text-sm font-medium transition-colors cursor-pointer"
          >
            Continuar
          </button>
        </div>
      </div>
    </div>
  );
}
