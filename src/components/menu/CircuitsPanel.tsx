import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Map as MapIcon, Route } from 'lucide-react';
import {
  MAPS,
  MAP_IDS,
  getActiveMapId,
  setActiveMapId,
  type MapDef,
  type MapId,
} from '../../engine/world/mapDefs';

/** Chave de sessionStorage usada para reabrir o painel Circuitos após o reload. */
export const MENU_PANEL_AFTER_RELOAD_KEY = 'classic_racing_menu_panel_after_reload';

const APPLY_DELAY_MS = 850;

/* --------------------------------------------------------------------------
   Chips de características (derivados do MapDef com base local por id)
   -------------------------------------------------------------------------- */
const LOCAL_CHIPS: Partial<Record<MapId, string[]>> = {
  coast: ['Ponte arqueada', 'Serra e baía'],
  desert: ['Mesas vermelhas', 'Oásis', 'Paisagens por reta'],
};

const THEME_TAGS: Record<MapId, string> = {
  coast: 'COSTEIRO',
  desert: 'DESÉRTICO',
  alpine: 'ALPINO',
};

function chipsFor(def: MapDef): string[] {
  const kmMatch =
    def.description.match(/~?\s*(\d+[.,]\d+)\s*km/i) ??
    def.startBannerSubtitle?.match(/(\d+[.,]\d+)\s*km/i);
  const kmChip = kmMatch ? `~${kmMatch[1].replace('.', ',')} km` : 'Circuito fechado';
  const features: string[] = [];
  if (def.hasBridge) features.push('Ponte arqueada');
  if (def.water?.kind === 'oasis') features.push('Oásis');
  if (def.water?.kind === 'bay') features.push('Serra e baía');
  if (def.theme === 'alpine') {
    features.push('Neve e Gelo');
    if (def.water?.kind === 'lake') features.push('Lago Congelado');
    else if (/lago congelado/i.test(def.description)) features.push('Lago Congelado');
    if (/telef[ée]rico|g[oô]ndola/i.test(def.description) || def.theme === 'alpine') {
      features.push('Teleférico');
    }
    if (/chal[ée]s?/i.test(def.description)) features.push('Chalés');
  }
  const base = LOCAL_CHIPS[def.id]?.length ? LOCAL_CHIPS[def.id]! : features;
  const chips = [kmChip, ...base];
  // Remove duplicatas preservando a ordem
  return chips.filter((chip, i) => chips.indexOf(chip) === i).slice(0, 5);
}

/* --------------------------------------------------------------------------
   Mini-mapa: sampler de Catmull-Rom fechado (mesma tensão do mapLayout)
   -------------------------------------------------------------------------- */
const CATMULL_TENSION = 0.45;
const TARGET_SAMPLES = 220;

interface XY {
  x: number;
  y: number;
}

interface CircuitGeometry {
  path: string;
  viewBox: string;
  start: XY;
  startDir: XY;
  markerHalf: number;
  markerRadius: number;
  points: XY[];
}

function circuitControlPoints(def: MapDef): Array<{ x: number; z: number }> {
  const fallback = (def as unknown as { circuit?: Array<{ x: number; z: number }> }).circuit;
  const pts = def.circuitPoints ?? fallback ?? [];
  return pts.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z));
}

function sampleClosedCatmullRom(pts: Array<{ x: number; z: number }>, totalSamples: number): XY[] {
  const n = pts.length;
  if (n < 3) return [];
  const perSeg = Math.max(4, Math.round(totalSamples / n));
  const s = (1 - CATMULL_TENSION) * 0.5;
  const out: XY[] = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const t0x = (p2.x - p0.x) * s;
    const t0z = (p2.z - p0.z) * s;
    const t1x = (p3.x - p1.x) * s;
    const t1z = (p3.z - p1.z) * s;
    for (let j = 0; j < perSeg; j += 1) {
      const t = j / perSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      const x = h00 * p1.x + h10 * t0x + h01 * p2.x + h11 * t1x;
      const z = h00 * p1.z + h10 * t0z + h01 * p2.z + h11 * t1z;
      // espelha z em y (norte/circuito em cima)
      out.push({ x, y: -z });
    }
  }
  return out;
}

function buildGeometry(def: MapDef): CircuitGeometry | null {
  const ctrl = circuitControlPoints(def);
  const points = sampleClosedCatmullRom(ctrl, TARGET_SAMPLES);
  if (points.length < 3) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  const pad = Math.max(w, h) * 0.09;
  const viewBox = `${(minX - pad).toFixed(1)} ${(minY - pad).toFixed(1)} ${(w + pad * 2).toFixed(1)} ${(h + pad * 2).toFixed(1)}`;
  const path = `M ${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')} Z`;

  const start = points[0];
  const next = points[1] ?? { x: start.x + 1, y: start.y };
  const dx = next.x - start.x;
  const dy = next.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const startDir = { x: dx / len, y: dy / len };
  const diag = Math.max(w, h);
  return {
    path,
    viewBox,
    start,
    startDir,
    markerHalf: diag * 0.032,
    markerRadius: diag * 0.03,
    points,
  };
}

function CircuitMiniMap({ def }: { def: MapDef }) {
  const geom = useMemo(() => buildGeometry(def), [def]);
  const accent = def.ui?.accent ?? '#fbbf24';
  const accentSoft = def.ui?.accentSoft ?? '#fde68a';
  const water = def.water;

  if (!geom) return null;

  const bar = {
    x1: geom.start.x - geom.startDir.y * geom.markerHalf,
    y1: geom.start.y + geom.startDir.x * geom.markerHalf,
    x2: geom.start.x + geom.startDir.y * geom.markerHalf,
    y2: geom.start.y - geom.startDir.x * geom.markerHalf,
  };

  return (
    <svg
      viewBox={geom.viewBox}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Traçado do circuito ${def.name}`}
    >
      {water ? (
        <ellipse
          cx={water.x}
          cy={-water.z}
          rx={water.width / 2}
          ry={water.depth / 2}
          fill={accentSoft}
          opacity="0.16"
        />
      ) : null}
      <path
        d={geom.path}
        fill="none"
        stroke={accent}
        strokeOpacity="0.32"
        strokeWidth={7}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={geom.path}
        fill="none"
        stroke={accentSoft}
        strokeWidth={2.6}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={geom.path}
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.55"
        strokeWidth={1}
        strokeLinejoin="round"
        strokeLinecap="round"
        strokeDasharray="1 5"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={bar.x1}
        y1={bar.y1}
        x2={bar.x2}
        y2={bar.y2}
        stroke="#fde68a"
        strokeWidth={4}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle
        cx={geom.start.x}
        cy={geom.start.y}
        r={geom.markerRadius}
        fill="#fbbf24"
        stroke="#1a1204"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/* --------------------------------------------------------------------------
   Artes inline dos circuitos (flat / low-poly)
   -------------------------------------------------------------------------- */
function CoastArt() {
  return (
    <svg viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="chcoast-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#141b38" />
          <stop offset="36%" stopColor="#3b2a5c" />
          <stop offset="64%" stopColor="#a8464f" />
          <stop offset="85%" stopColor="#e87a4a" />
          <stop offset="100%" stopColor="#f7b267" />
        </linearGradient>
        <linearGradient id="chcoast-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d97a52" />
          <stop offset="38%" stopColor="#5b4a6e" />
          <stop offset="100%" stopColor="#131d36" />
        </linearGradient>
        <radialGradient id="chcoast-sun" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff3d1" />
          <stop offset="52%" stopColor="#ffd27a" />
          <stop offset="100%" stopColor="#ffb057" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="chcoast-ridge" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b2b50" />
          <stop offset="100%" stopColor="#141a30" />
        </linearGradient>
      </defs>

      <rect width="400" height="180" fill="url(#chcoast-sky)" />
      <circle cx="286" cy="92" r="58" fill="url(#chcoast-sun)" opacity="0.9" />
      <circle cx="286" cy="92" r="21" fill="#ffe3a8" />

      <path d="M 36 50 H 146" stroke="#f6b48a" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
      <path d="M 208 38 H 262" stroke="#f6b48a" strokeOpacity="0.25" strokeWidth="2" strokeLinecap="round" />
      <path d="M 300 28 H 352" stroke="#f6b48a" strokeOpacity="0.2" strokeWidth="2" strokeLinecap="round" />

      {/* montanhas distantes (serra) */}
      <path
        d="M 0 110 L 44 78 L 78 94 L 122 62 L 164 98 L 204 74 L 250 104 L 300 82 L 356 108 L 400 88 L 400 124 L 0 124 Z"
        fill="#3d3159"
        opacity="0.9"
      />
      <path
        d="M 0 122 L 34 102 L 62 114 L 96 86 L 132 116 L 176 98 L 224 122 L 268 106 L 318 124 L 366 104 L 400 120 L 400 134 L 0 134 Z"
        fill="url(#chcoast-ridge)"
      />

      {/* mar */}
      <rect x="0" y="121" width="400" height="59" fill="url(#chcoast-sea)" />
      <g fill="#ffd08a">
        <ellipse cx="286" cy="128" rx="26" ry="2" opacity="0.65" />
        <ellipse cx="286" cy="135" rx="18" ry="1.6" opacity="0.5" />
        <ellipse cx="286" cy="142" rx="11" ry="1.4" opacity="0.35" />
      </g>
      <path d="M 16 138 Q 68 134 120 138" stroke="#8a7fae" strokeOpacity="0.35" strokeWidth="1.5" fill="none" />
      <path d="M 54 152 Q 116 148 178 152" stroke="#8a7fae" strokeOpacity="0.25" strokeWidth="1.5" fill="none" />

      {/* pinheiros */}
      <g fill="#101a2c">
        <path d="M 30 154 L 44 112 L 58 154 Z" />
        <path d="M 36 142 L 44 120 L 52 142 Z" fill="#182740" />
        <path d="M 66 158 L 78 122 L 90 158 Z" />
        <path d="M 8 160 L 19 128 L 30 160 Z" />
        <rect x="42" y="152" width="4" height="9" />
        <rect x="76" y="156" width="3.5" height="8" />
      </g>

      {/* ponte arqueada sobre a baía */}
      <g>
        <path d="M 226 140 L 400 140" stroke="#0b1222" strokeWidth="5.5" strokeLinecap="round" />
        <path d="M 232 137.5 L 398 137.5" stroke="#ffcf8a" strokeOpacity="0.55" strokeWidth="1.2" />
        {[246, 286, 326, 366].map((x) => (
          <path
            key={x}
            d={`M ${x} 162 Q ${x + 20} 134 ${x + 40} 162`}
            stroke="#0b1222"
            strokeWidth="4.5"
            fill="none"
          />
        ))}
        {[246, 286, 326, 366, 392].map((x) => (
          <rect key={`pier-${x}`} x={x - 3} y="140" width="6" height="21" fill="#0a1020" />
        ))}
      </g>
    </svg>
  );
}

function DesertArt() {
  return (
    <svg viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="chdesert-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b1533" />
          <stop offset="32%" stopColor="#7a2f3e" />
          <stop offset="60%" stopColor="#c94f37" />
          <stop offset="83%" stopColor="#ef8a4b" />
          <stop offset="100%" stopColor="#f6c07a" />
        </linearGradient>
        <radialGradient id="chdesert-sun" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff0c9" />
          <stop offset="52%" stopColor="#ffd27a" />
          <stop offset="100%" stopColor="#ff9e4a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="chdesert-mesa" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a8442e" />
          <stop offset="100%" stopColor="#5e211b" />
        </linearGradient>
        <linearGradient id="chdesert-dune" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c1653a" />
          <stop offset="100%" stopColor="#6f2a1d" />
        </linearGradient>
      </defs>

      <rect width="400" height="180" fill="url(#chdesert-sky)" />
      <circle cx="296" cy="96" r="64" fill="url(#chdesert-sun)" opacity="0.92" />
      <circle cx="296" cy="96" r="25" fill="#ffdf9f" />

      <path d="M 36 46 H 128" stroke="#f8b48c" strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />
      <path d="M 190 34 H 248" stroke="#f8b48c" strokeOpacity="0.28" strokeWidth="2" strokeLinecap="round" />

      {/* mesas ao longe */}
      <path
        d="M 0 132 L 26 128 L 34 104 L 92 102 L 102 126 L 150 128 L 160 110 L 214 108 L 224 130 L 282 130 L 292 112 L 342 110 L 352 130 L 400 126 L 400 152 L 0 152 Z"
        fill="#7c2f2a"
        opacity="0.72"
      />
      {/* mesas médias */}
      <path d="M 58 152 L 66 114 L 78 105 L 128 103 L 140 113 L 148 152 Z" fill="url(#chdesert-mesa)" />
      <path d="M 232 154 L 240 121 L 252 115 L 292 113 L 302 123 L 310 154 Z" fill="url(#chdesert-mesa)" opacity="0.94" />
      <path d="M 190 152 L 196 134 L 222 130 L 230 152 Z" fill="#8a3527" opacity="0.85" />
      <path
        d="M 80 117 H 126 M 86 127 H 138 M 246 125 H 290 M 244 137 H 304"
        stroke="#f0a06a"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />

      {/* dunas */}
      <path
        d="M 0 152 Q 70 136 150 148 Q 230 160 300 142 Q 350 132 400 146 L 400 180 L 0 180 Z"
        fill="url(#chdesert-dune)"
      />
      <path d="M 0 165 Q 90 151 190 161 Q 290 171 400 157 L 400 180 L 0 180 Z" fill="#4f1d18" opacity="0.7" />
      <path
        d="M 150 170 Q 176 156 214 154 Q 254 151 288 153"
        stroke="#f6b46c"
        strokeOpacity="0.3"
        strokeWidth="2.5"
        fill="none"
        strokeLinecap="round"
      />

      {/* cactos */}
      <g fill="#221018">
        <rect x="44" y="124" width="7" height="42" rx="3.5" />
        <rect x="33" y="134" width="6" height="17" rx="3" />
        <rect x="33" y="134" width="15" height="5.5" rx="2.7" />
        <rect x="53" y="127" width="6" height="15" rx="3" />
        <rect x="46" y="137" width="13" height="5.5" rx="2.7" />
        <rect x="352" y="132" width="6" height="34" rx="3" />
        <rect x="342" y="140" width="5" height="14" rx="2.5" />
        <rect x="342" y="140" width="13" height="4.8" rx="2.4" />
        <rect x="360" y="136" width="5" height="13" rx="2.5" />
        <rect x="356" y="143" width="10" height="4.8" rx="2.4" />
        <rect x="196" y="145" width="5" height="21" rx="2.5" opacity="0.85" />
        <rect x="190" y="151" width="4" height="9" rx="2" opacity="0.85" />
        <rect x="190" y="151" width="9" height="3.5" rx="1.8" opacity="0.85" />
      </g>
    </svg>
  );
}

function SnowPine({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x="-1.6" y="-6" width="3.2" height="8" fill="#1a2a3a" />
      <path d="M 0 -42 L 13 -18 L 7 -19 L 17 0 L -17 0 L -7 -19 L -13 -18 Z" fill="#14364d" />
      <path
        d="M 0 -42 L 8.5 -25 L 4 -26.5 L 0 -30 L -4 -26.5 L -8.5 -25 Z"
        fill="#eef7ff"
        opacity="0.92"
      />
      <path
        d="M 0 -24 L 12 -4 L 5 -6 L 3 -2 L -3 -2 L -5 -6 L -12 -4 Z"
        fill="#dcecfb"
        opacity="0.55"
      />
    </g>
  );
}

function AlpineArt() {
  return (
    <svg viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="chalpine-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0d2140" />
          <stop offset="30%" stopColor="#2f4f78" />
          <stop offset="56%" stopColor="#7d7fa6" />
          <stop offset="76%" stopColor="#d98ea0" />
          <stop offset="100%" stopColor="#ffd7b5" />
        </linearGradient>
        <radialGradient id="chalpine-sun" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff6e6" />
          <stop offset="48%" stopColor="#ffd0b0" />
          <stop offset="100%" stopColor="#ff9f7a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="chalpine-peak-lit" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f4faff" />
          <stop offset="58%" stopColor="#cfe2f4" />
          <stop offset="100%" stopColor="#9db9d8" />
        </linearGradient>
        <linearGradient id="chalpine-peak-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#b7cde5" />
          <stop offset="55%" stopColor="#7f9bbb" />
          <stop offset="100%" stopColor="#4f6a8b" />
        </linearGradient>
        <linearGradient id="chalpine-rock" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3d5677" />
          <stop offset="100%" stopColor="#1b2e47" />
        </linearGradient>
        <linearGradient id="chalpine-ice" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e2f4ff" />
          <stop offset="42%" stopColor="#96c8e6" />
          <stop offset="100%" stopColor="#3b6d96" />
        </linearGradient>
        <linearGradient id="chalpine-snow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#c2d8ee" />
        </linearGradient>
        <linearGradient id="chalpine-roof" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#d7e7f6" />
        </linearGradient>
        <radialGradient id="chalpine-window" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffe7ad" />
          <stop offset="50%" stopColor="#ffbf5e" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ff9d3c" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* céu alpino: azul-gelo no topo, alpenglow rosado no horizonte */}
      <rect width="400" height="180" fill="url(#chalpine-sky)" />
      <circle cx="292" cy="94" r="64" fill="url(#chalpine-sun)" opacity="0.9" />
      <circle cx="292" cy="94" r="20" fill="#fff1db" />

      {/* cirros rosados */}
      <path d="M 34 48 H 132" stroke="#f7c3c4" strokeOpacity="0.4" strokeWidth="2" strokeLinecap="round" />
      <path d="M 196 36 H 252" stroke="#f7c3c4" strokeOpacity="0.28" strokeWidth="2" strokeLinecap="round" />
      <path d="M 300 24 H 360" stroke="#f7c3c4" strokeOpacity="0.22" strokeWidth="2" strokeLinecap="round" />

      {/* picos distantes */}
      <path
        d="M 0 124 L 34 88 L 58 102 L 96 66 L 128 98 L 172 78 L 212 112 L 262 84 L 312 114 L 358 92 L 400 112 L 400 142 L 0 142 Z"
        fill="#6d84a4"
        opacity="0.78"
      />
      <path
        d="M 34 88 L 44 98 L 37 101 L 32 96 Z M 96 66 L 110 84 L 100 88 L 93 79 L 88 83 Z M 172 78 L 183 90 L 175 93 L 169 85 Z M 262 84 L 276 98 L 265 101 L 258 93 Z M 358 92 L 368 102 L 361 105 L 355 99 Z"
        fill="#e3eefb"
        opacity="0.85"
      />

      {/* pico principal — Pico Glacial */}
      <path d="M 62 142 L 140 34 L 204 142 Z" fill="url(#chalpine-peak-lit)" />
      <path d="M 140 34 L 204 142 L 128 142 L 140 96 Z" fill="url(#chalpine-peak-shade)" />
      <path d="M 140 34 L 128 142 L 108 142 L 128 92 Z" fill="#e9f4ff" opacity="0.6" />
      <path d="M 140 34 L 152 66 L 140 78 L 130 62 Z" fill="#ffffff" opacity="0.85" />
      <path d="M 112 142 L 130 108 L 140 120 L 150 102 L 168 142 Z" fill="url(#chalpine-rock)" opacity="0.9" />
      <path d="M 130 108 L 140 120 L 150 102" stroke="#cfe2f4" strokeOpacity="0.55" strokeWidth="1.4" fill="none" />

      {/* pico secundário (direita) */}
      <path d="M 196 142 L 252 56 L 304 142 Z" fill="#dcebfa" />
      <path d="M 252 56 L 304 142 L 240 142 L 250 100 Z" fill="#8dabc9" />
      <path d="M 252 56 L 260 78 L 250 86 L 242 74 Z" fill="#ffffff" opacity="0.8" />
      <path d="M 244 142 L 252 118 L 262 128 L 270 112 L 282 142 Z" fill="url(#chalpine-rock)" opacity="0.82" />

      {/* cumeeira nevada */}
      <path
        d="M 0 140 Q 52 128 104 136 Q 158 144 214 134 Q 270 124 330 136 Q 368 143 400 134 L 400 180 L 0 180 Z"
        fill="url(#chalpine-snow)"
      />

      {/* lago congelado */}
      <ellipse cx="262" cy="160" rx="92" ry="19" fill="url(#chalpine-ice)" />
      <ellipse cx="262" cy="160" rx="92" ry="19" fill="none" stroke="#eaf7ff" strokeOpacity="0.55" strokeWidth="1.2" />
      <path
        d="M 202 155 L 238 160 L 224 164 M 252 150 L 286 158 L 306 155 M 268 168 L 302 162 M 232 170 L 258 172"
        stroke="#ffffff"
        strokeOpacity="0.45"
        strokeWidth="1.1"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M 286 146 Q 318 144 344 150"
        stroke="#ffe1c4"
        strokeOpacity="0.5"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />

      {/* teleférico */}
      <path
        d="M 20 120 Q 168 88 332 40"
        stroke="#0d1a2c"
        strokeWidth="1.7"
        fill="none"
        strokeLinecap="round"
      />
      <path d="M 20 123 Q 168 91 332 43" stroke="#0d1a2c" strokeOpacity="0.35" strokeWidth="1" fill="none" />
      {/* cabine 1 */}
      <g>
        <line x1="118" y1="96" x2="118" y2="104" stroke="#0d1a2c" strokeWidth="1.4" />
        <rect x="111" y="100" width="14" height="3" rx="1.5" fill="#0d1a2c" />
        <rect x="109" y="103" width="18" height="13" rx="3.5" fill="#b23a3f" />
        <rect x="109" y="112" width="18" height="4" rx="2" fill="#8f2a30" />
        <rect x="112" y="106" width="12" height="5" rx="1.4" fill="#ffe3a6" />
      </g>
      {/* cabine 2 */}
      <g>
        <line x1="240" y1="64" x2="240" y2="72" stroke="#0d1a2c" strokeWidth="1.4" />
        <rect x="233" y="68" width="14" height="3" rx="1.5" fill="#0d1a2c" />
        <rect x="231" y="71" width="18" height="13" rx="3.5" fill="#24506b" />
        <rect x="231" y="80" width="18" height="4" rx="2" fill="#183b52" />
        <rect x="234" y="74" width="12" height="5" rx="1.4" fill="#ffe3a6" />
      </g>

      {/* chalé com janela quente */}
      <g>
        <circle cx="72" cy="158" r="19" fill="url(#chalpine-window)" opacity="0.85" />
        <rect x="94" y="120" width="8" height="20" fill="#3b2a2b" />
        <rect x="92.5" y="117.5" width="11" height="4.5" rx="1.5" fill="#f2f8ff" />
        <path
          d="M 100 114 Q 105 108 101 103 Q 108 107 104 113"
          stroke="#d9e3ee"
          strokeOpacity="0.45"
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
        />
        <rect x="42" y="146" width="66" height="28" fill="#4a2f24" />
        <rect x="42" y="146" width="16" height="28" fill="#38221b" />
        <path d="M 34 148 L 75 126 L 116 148 Z" fill="url(#chalpine-roof)" />
        <path
          d="M 34 148 L 75 126 L 116 148 L 110 151 L 75 132 L 40 151 Z"
          fill="#9fb9d5"
          opacity="0.45"
        />
        <rect x="66" y="154" width="12" height="12" rx="1.5" fill="#ffd27a" />
        <rect x="71.4" y="154" width="1.2" height="12" fill="#7a4a20" />
        <rect x="66" y="159.4" width="12" height="1.2" fill="#7a4a20" />
        <rect x="88" y="156" width="9" height="18" rx="1" fill="#2a1a15" />
        <path d="M 44 174 H 108" stroke="#b9d2e8" strokeOpacity="0.5" strokeWidth="1.5" />
      </g>

      {/* pinheiros nevados */}
      <SnowPine x={24} y={172} s={0.72} />
      <SnowPine x={132} y={166} s={0.62} />
      <SnowPine x={338} y={172} s={0.95} />
      <SnowPine x={368} y={172} s={0.72} />
      <SnowPine x={388} y={170} s={0.5} />

      {/* neve acumulada na frente */}
      <path
        d="M 0 170 Q 70 160 150 168 Q 240 176 320 168 Q 366 163 400 168 L 400 180 L 0 180 Z"
        fill="#ffffff"
        opacity="0.9"
      />
      <path
        d="M 0 175 Q 90 168 190 174 Q 300 180 400 172 L 400 180 L 0 180 Z"
        fill="#a9c6e2"
        opacity="0.45"
      />

      {/* flocos de neve */}
      <g fill="#ffffff">
        <circle cx="54" cy="34" r="1.4" opacity="0.8" />
        <circle cx="88" cy="56" r="1" opacity="0.55" />
        <circle cx="162" cy="26" r="1.2" opacity="0.65" />
        <circle cx="206" cy="58" r="1.5" opacity="0.7" />
        <circle cx="236" cy="28" r="1" opacity="0.5" />
        <circle cx="272" cy="48" r="1.3" opacity="0.65" />
        <circle cx="326" cy="28" r="1.1" opacity="0.55" />
        <circle cx="350" cy="62" r="1.4" opacity="0.7" />
        <circle cx="374" cy="82" r="1" opacity="0.5" />
        <circle cx="18" cy="72" r="1.2" opacity="0.55" />
        <circle cx="188" cy="96" r="1" opacity="0.45" />
        <circle cx="316" cy="96" r="1.2" opacity="0.5" />
        <circle cx="60" cy="96" r="1.1" opacity="0.45" />
        <circle cx="288" cy="16" r="0.9" opacity="0.5" />
      </g>
    </svg>
  );
}

function MapArt({ id }: { id: MapId }) {
  if (id === 'alpine') return <AlpineArt />;
  if (id === 'desert') return <DesertArt />;
  return <CoastArt />;
}

/* --------------------------------------------------------------------------
   Painel
   -------------------------------------------------------------------------- */
export interface CircuitsPanelProps {
  /** Chamado ao iniciar a aplicação de um circuito (para travar/avisar o shell). */
  onApplyingChange?: (applying: boolean) => void;
}

export function CircuitsPanel({ onApplyingChange }: CircuitsPanelProps) {
  const [activeId, setActiveId] = useState<MapId>(() => getActiveMapId());
  const [applying, setApplying] = useState<MapId | null>(null);
  const timersRef = useRef<number[]>([]);
  const activeDef = MAPS[activeId];

  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
  }, []);

  const handleUse = useCallback(
    (id: MapId) => {
      if (id === activeId || applying) return;
      setApplying(id);
      onApplyingChange?.(true);
      try {
        window.sessionStorage.setItem(MENU_PANEL_AFTER_RELOAD_KEY, 'circuits');
      } catch {
        // sessionStorage indisponível: o menu volta para Início após o reload
      }
      setActiveMapId(id);
      const reloadTimer = window.setTimeout(() => {
        try {
          window.location.reload();
        } catch {
          try {
            window.location.href = window.location.href;
          } catch {
            // sem window navegável (ex.: teste): libera o overlay abaixo
          }
        }
      }, APPLY_DELAY_MS);
      // Fallback caso o reload não aconteça (bloqueado em teste/iframe).
      const releaseTimer = window.setTimeout(() => {
        setActiveId(id);
        setApplying(null);
        onApplyingChange?.(false);
      }, APPLY_DELAY_MS + 4000);
      timersRef.current.push(reloadTimer, releaseTimer);
    },
    [activeId, applying, onApplyingChange],
  );

  const applyingDef = applying ? MAPS[applying] : null;

  return (
    <div className="ch-stack ch-circuits">
      <div className="ch-panel-head">
        <div>
          <h2 className="ch-panel-title">
            Circuitos <em>· {MAP_IDS.length} traçados</em>
          </h2>
          <p className="ch-panel-desc">
            Escolha entre {MAP_IDS.length} circuitos onde correr. Trocar de circuito salva a preferência
            e recarrega a pista e o cenário.
          </p>
        </div>
        <span className="ch-chip is-gold" title="Circuito ativo no jogo">
          <MapIcon size={12} /> {activeDef.name}
        </span>
      </div>

      <div className="ch-circuit-grid" role="group" aria-label="Circuitos disponíveis">
        {MAP_IDS.map((id) => {
          const def = MAPS[id];
          if (!def) return null;
          const isActive = id === activeId;
          const chips = chipsFor(def);
          const tag = def.ui?.chip ?? THEME_TAGS[id] ?? 'CIRCUITO';
          const titleId = `ch-circuit-title-${id}`;
          const descId = `ch-circuit-desc-${id}`;
          const isApplyingThis = applying === id;
          return (
            <article
              key={id}
              className={`ch-circuit-card${isActive ? ' is-active' : ''}${isApplyingThis ? ' is-applying' : ''}`}
              aria-labelledby={titleId}
              aria-describedby={descId}
              data-circuit-id={id}
              data-circuit-active={isActive ? 'true' : 'false'}
            >
              <div className="ch-circuit-art">
                <MapArt id={id} />
                <div className="ch-circuit-art-top">
                  {isActive ? (
                    <span className="ch-circuit-badge">
                      <Check size={12} aria-hidden="true" /> Em uso
                    </span>
                  ) : (
                    <span className="ch-circuit-tag">{tag}</span>
                  )}
                  {isActive ? <span className="ch-circuit-tag">{tag}</span> : null}
                </div>
              </div>

              <div className="ch-circuit-body">
                <div className="ch-circuit-main">
                  <div className="ch-circuit-heading">
                    <h3 id={titleId} className="ch-circuit-name">
                      {def.name}
                    </h3>
                    <span className="ch-circuit-sub">{def.subtitle}</span>
                  </div>
                  <p id={descId} className="ch-circuit-desc">
                    {def.description}
                  </p>
                  <ul className="ch-map-chips" aria-label={`Características de ${def.name}`}>
                    {chips.map((chip) => (
                      <li key={chip} className="ch-chip ch-map-chip">
                        {chip}
                      </li>
                    ))}
                  </ul>
                </div>

                <figure className="ch-circuit-map">
                  <CircuitMiniMap def={def} />
                  <figcaption>Traçado · {chips[0]}</figcaption>
                </figure>
              </div>

              <div className="ch-circuit-foot">
                <span className="ch-circuit-foot-hint">
                  {isActive
                    ? 'Circuito ativo no motor — o cenário atual é este.'
                    : 'Aplica a escolha e recarrega o cenário.'}
                </span>
                <button
                  type="button"
                  className={`ch-btn${isActive ? '' : ' is-gold'}`}
                  aria-pressed={isActive}
                  aria-label={
                    isActive
                      ? `${def.name} está em uso`
                      : `Usar este circuito: ${def.name} (recarrega a pista)`
                  }
                  onClick={() => handleUse(id)}
                  disabled={Boolean(applying) && !isApplyingThis}
                >
                  {isActive ? (
                    <>
                      <Check aria-hidden="true" /> Em uso
                    </>
                  ) : (
                    <>
                      <Route aria-hidden="true" /> {isApplyingThis ? 'Aplicando…' : 'Usar este circuito'}
                    </>
                  )}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {applyingDef ? (
        <div className="ch-map-applying ch-ui" role="status" aria-live="assertive" aria-label="Aplicando circuito">
          <div className="ch-map-applying-card">
            <span className="ch-map-applying-icon" aria-hidden="true">
              <MapIcon size={20} />
            </span>
            <span className="ch-map-applying-title">Aplicando circuito…</span>
            <span className="ch-map-applying-name">{applyingDef.name}</span>
            <span className="ch-map-applying-bar" aria-hidden="true">
              <span />
            </span>
            <span className="ch-map-applying-text">Recarregando a pista e o cenário…</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default CircuitsPanel;
