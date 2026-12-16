import React, { useEffect, useId, useMemo, useState } from 'react';
import type { DriveMode, TransmissionMode } from '../../engine/vehicles/carMechanics';

interface TachTick {
  val: number;
  label: number;
  isMajor: boolean;
  xOuter: number;
  yOuter: number;
  xInner: number;
  yInner: number;
  xText: number;
  yText: number;
  isRed: boolean;
}

interface SpeedTick {
  val: number;
  isMajor: boolean;
  xOuter: number;
  yOuter: number;
  xInner: number;
  yInner: number;
  xText: number;
  yText: number;
}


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
    const list: TachTick[] = [];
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
    const list: SpeedTick[] = [];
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

