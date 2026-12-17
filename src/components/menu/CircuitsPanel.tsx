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
export const MENU_PANEL_AFTER_RELOAD_KEY = 'challenger_menu_panel_after_reload';

const APPLY_DELAY_MS = 850;

/* --------------------------------------------------------------------------
   Chips de características (derivados do MapDef com base local por id)
   -------------------------------------------------------------------------- */
const LOCAL_CHIPS: Record<MapId, string[]> = {
  coast: ['Ponte arqueada', 'Serra e baía'],
  desert: ['Mesas vermelhas', 'Oásis', 'Paisagens por reta'],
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
  const base = LOCAL_CHIPS[def.id]?.length ? LOCAL_CHIPS[def.id] : features;
  const chips = [kmChip, ...base];
  // Remove duplicatas preservando a ordem
  return chips.filter((chip, i) => chips.indexOf(chip) === i).slice(0, 4);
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

function MapArt({ id }: { id: MapId }) {
  return id === 'desert' ? <DesertArt /> : <CoastArt />;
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
            Escolha onde correr. Trocar de circuito salva a preferência e recarrega a pista e o cenário.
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
          const tag = def.ui?.chip ?? (def.theme === 'desert' ? 'DESÉRTICO' : 'COSTEIRO');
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
