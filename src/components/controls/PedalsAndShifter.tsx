import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { DriveMode, TransmissionMode } from '../../engine/vehicles/carMechanics';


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
  compact?: boolean;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/**
 * Analog touch pedal:
 * - pointer Y position maps to 0..1 (bottom = soft, top = full)
 * - on touch down the value snaps immediately (so a quick tap still works)
 * - while dragging, the target follows the finger and the emitted value is
 *   lerped frame-by-frame (requestAnimationFrame) to avoid jumps
 * - releasing smoothly ramps back to 0
 */
function useAnalogPedal(onChange: (value: number) => void) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const targetRef = useRef(0);
  const currentRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef(0);
  const pressedRef = useRef(false);

  const [pressure, setPressure] = useState(0);
  const [holding, setHolding] = useState(false);

  const step = useCallback((time: number) => {
    const elapsed = lastTickRef.current > 0 ? (time - lastTickRef.current) / 1000 : 1 / 60;
    lastTickRef.current = time;
    const dt = Math.min(0.05, Math.max(0, elapsed));

    const target = targetRef.current;
    const current = currentRef.current;
    // Fast attack / fast release, time-based exponential lerp (framerate independent).
    const rate = target >= current ? 18 : 26;
    const factor = dt > 0 ? 1 - Math.exp(-rate * dt) : 1;
    let next = current + (target - current) * factor;
    if (Math.abs(target - next) < 0.002) next = target;

    currentRef.current = next;
    onChangeRef.current(next);
    setPressure(next);

    if (next !== target) {
      rafRef.current = requestAnimationFrame(step);
    } else {
      rafRef.current = null;
    }
  }, []);

  const schedule = useCallback(() => {
    if (rafRef.current != null) return;
    lastTickRef.current = performance.now();
    rafRef.current = requestAnimationFrame(step);
  }, [step]);

  useEffect(
    () => () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    },
    [],
  );

  const valueFromPointer = (e: React.PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.height <= 0) return 0;
    // Bottom of pedal = soft (0), top of pedal = full (1).
    return clamp01((rect.bottom - e.clientY) / rect.height);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pressedRef.current = true;
    setHolding(true);

    const value = valueFromPointer(e);
    targetRef.current = value;
    // Immediate response on touch so a quick tap behaves like before.
    currentRef.current = value;
    onChangeRef.current(value);
    setPressure(value);

    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pressedRef.current) return;
    e.preventDefault();
    targetRef.current = valueFromPointer(e);
    schedule();
  };

  const release = () => {
    if (!pressedRef.current) return;
    pressedRef.current = false;
    setHolding(false);
    targetRef.current = 0;
    schedule();
  };

  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    release();
  };

  const handlers = {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: release,
    onLostPointerCapture: release,
  };

  return { pressure, holding, handlers };
}

export const PedalsControl = React.memo(function PedalsControl({
  throttleActive,
  brakeActive,
  onThrottleChange,
  onBrakeChange,
  handbrakeActive = false,
  onHandbrakeChange,
  compact = false,
}: PedalsProps) {
  const [holdingDrift, setHoldingDrift] = useState(false);
  const throttlePedal = useAnalogPedal(onThrottleChange);
  const brakePedal = useAnalogPedal(onBrakeChange);

  const isDrifting = handbrakeActive || holdingDrift;
  const brakeLevel = Math.max(brakePedal.pressure, clamp01(brakeActive));
  const throttleLevel = Math.max(throttlePedal.pressure, clamp01(throttleActive));
  const isBraking = brakeLevel > 0.05 || brakePedal.holding;
  const isGassing = throttleLevel > 0.05 || throttlePedal.holding;

  return (
    <div className={`select-none touch-none flex items-end ${compact ? 'gap-2' : 'gap-2.5 sm:gap-3.5'}`}>
      {onHandbrakeChange && (
        <div className={`flex flex-col items-center ${compact ? 'gap-1.5' : 'gap-2'}`}>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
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
        </div>
      )}

      {/* Medium Translucent FREIO Pedal */}
      <button
        type="button"
        aria-label="Pedal do Freio"
        title="Freio (S ou ↓)"
        {...brakePedal.handlers}
        className={`relative flex flex-col items-center justify-between rounded-2xl border transition-all duration-75 cursor-pointer overflow-hidden ${
          compact ? 'w-[58px] h-[78px] p-2' : 'w-[68px] h-[90px] sm:w-[76px] sm:h-[100px] p-2.5'
        } ${
          isBraking
            ? 'translate-y-1 scale-[0.95] bg-red-500/32 border-red-200/90 shadow-[0_0_20px_rgba(248,113,113,0.48),inset_0_1px_1px_rgba(255,255,255,0.5)]'
            : 'bg-[#0f172a]/55 border-white/45 hover:bg-[#1e293b]/70 shadow-[0_8px_22px_rgba(0,0,0,0.36),inset_0_1px_1px_rgba(255,255,255,0.42)]'
        }`}
      >
        {/* Analog pressure fill */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-red-400/80 via-red-400/45 to-red-200/10"
          style={{
            height: `${Math.round(brakeLevel * 100)}%`,
            opacity: brakeLevel > 0.01 ? 0.35 + brakeLevel * 0.5 : 0,
          }}
        />

        {/* Translucent Horizontal Pedal Grip Bars */}
        <div className={`relative z-10 w-full flex flex-col ${compact ? 'gap-1.5 pt-0.5' : 'gap-1.5 sm:gap-2 pt-0.5'}`}>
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
          className={`relative z-10 ${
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
        title="Acelerador (W / ↑)"
        {...throttlePedal.handlers}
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

        {/* Analog pressure fill */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-0 bg-gradient-to-t from-cyan-300/85 via-cyan-300/45 to-cyan-100/10"
          style={{
            height: `${Math.round(throttleLevel * 100)}%`,
            opacity: throttleLevel > 0.01 ? 0.3 + throttleLevel * 0.5 : 0,
          }}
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

