import React, { useMemo } from 'react';
import type { RaceNpcDot } from '../../engine/vehicles/carMechanics';
import { getMiniMapData } from '../../engine/world/mapLayout';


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
      role="img"
      aria-label="Minimapa do circuito com a posição do seu carro e dos rivais"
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

