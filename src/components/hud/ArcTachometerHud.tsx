import React, { useId } from 'react';
import type { DriveMode, TransmissionMode } from '../../engine/vehicles/carMechanics';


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

const TACH_SEGMENTS: ArcSegmentDef[] = (() => {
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
})();

const TACH_INNER_RAIL_PATH = buildTachArcPath(120, 96, 65.5, TACH_START_DEG, TACH_END_DEG);
const TACH_REDLINE_RAIL_PATH = buildTachArcPath(
  120,
  96,
  65.5,
  TACH_START_DEG + (20 / TACH_SEGMENT_COUNT) * (TACH_END_DEG - TACH_START_DEG),
  TACH_END_DEG,
);

/**
 * The 26 LED wedges only change when the lit count changes (every ~250 RPM), so this subtree is
 * memoized on its own: the 20 Hz telemetry ticks that only move the speed digits skip diffing the
 * whole arc.
 */
const TachArc = React.memo(function TachArc({
  uid,
  litCount,
  isRevLimiter,
}: {
  uid: string;
  litCount: number;
  isRevLimiter: boolean;
}) {
  return (
    <svg viewBox="0 0 240 132" className="block w-full h-auto overflow-visible">
      <defs>
        <radialGradient id={`tachMist_${uid}`} cx="50%" cy="62%" r="48%">
          <stop offset="0%" stopColor="rgba(6, 11, 20, 0.44)" />
          <stop offset="68%" stopColor="rgba(6, 11, 20, 0.16)" />
          <stop offset="100%" stopColor="rgba(6, 11, 20, 0)" />
        </radialGradient>
      </defs>

      <ellipse cx="120" cy="84" rx="92" ry="62" fill={`url(#tachMist_${uid})`} />

      <path
        d={TACH_INNER_RAIL_PATH}
        fill="none"
        stroke="rgba(255, 255, 255, 0.24)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d={TACH_REDLINE_RAIL_PATH}
        fill="none"
        stroke={isRevLimiter ? 'rgba(248, 113, 113, 0.95)' : 'rgba(239, 68, 68, 0.65)'}
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {TACH_SEGMENTS.map((seg) => {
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
  );
});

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

  const clampedRpm = Math.max(0, Math.min(TACH_MAX_RPM, rpm));
  const rpmRatio = clampedRpm / TACH_MAX_RPM;
  const litCount = Math.max(1, Math.round(rpmRatio * TACH_SEGMENT_COUNT));
  const isShiftZone = clampedRpm >= 5200;
  const isRevLimiter = clampedRpm >= 5900;

  const roundedSpeed = Math.min(999, Math.max(0, Math.round(speedKmh)));
  const speedDigits = String(roundedSpeed).padStart(3, '0').split('');
  const firstNonZeroIdx = roundedSpeed === 0 ? 2 : speedDigits.findIndex((d) => d !== '0');

  const gearDisplay = formatGearOrdinal(gear, gearLabel);

  // --- speed feel: digits grow, glow and quake as the car nears its top speed ---
  const speedScale = 1 + Math.min(0.2, Math.max(0, (roundedSpeed - 110) / 780));
  const isFast = roundedSpeed >= 165;
  const isBlazing = roundedSpeed >= 205;
  const speedShakeClass = roundedSpeed >= 235
    ? ' tach-quake-hard'
    : roundedSpeed >= 190
      ? ' tach-quake'
      : '';
  const speedShadow = isBlazing
    ? '0 0 26px rgba(56, 189, 248, 0.85), 0 0 46px rgba(34, 211, 238, 0.42), 0 2px 10px rgba(0, 0, 0, 0.92)'
    : isFast
      ? '0 0 20px rgba(103, 232, 249, 0.62), 0 0 34px rgba(34, 211, 238, 0.24), 0 2px 10px rgba(0, 0, 0, 0.92)'
      : isRevLimiter
        ? '0 0 16px rgba(239, 68, 68, 0.48), 0 2px 10px rgba(0, 0, 0, 0.92)'
        : '0 0 14px rgba(103, 232, 249, 0.36), 0 2px 10px rgba(0, 0, 0, 0.92)';

  return (
    <div
      aria-label={`Velocímetro ${roundedSpeed} km/h, ${Math.round(clampedRpm)} RPM`}
      className={`pointer-events-none select-none flex flex-col items-center ${
        compact ? 'w-[180px]' : 'w-[228px] sm:w-[242px]'
      }`}
    >
      {/* Curved Segmented-LED Arc + Centered Gear & Digital Speed */}
      <div className="relative w-full">
        <TachArc uid={uid} litCount={litCount} isRevLimiter={isRevLimiter} />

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
          <div className="relative mt-0.5 flex items-baseline gap-1">
            {isBlazing && (
              <span
                className="tach-200-chip pointer-events-none absolute -top-2.5 right-full mr-1 font-display text-[10px] font-bold italic tracking-[0.08em] text-cyan-200"
                style={{ textShadow: '0 0 12px rgba(34, 211, 238, 0.95), 0 1px 4px rgba(0, 0, 0, 0.9)' }}
              >
                200+
              </span>
            )}
            <span
              className={`${
                compact ? 'text-[34px]' : 'text-[44px] sm:text-[48px]'
              } font-display font-extrabold italic leading-[0.88] tracking-[-0.02em]${speedShakeClass}`}
              style={{
                fontVariantNumeric: 'tabular-nums',
                textShadow: speedShadow,
                transform: `scale(${speedScale.toFixed(3)})`,
                transformOrigin: '50% 78%',
                display: 'inline-block',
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
