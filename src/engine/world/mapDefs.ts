// Registry of playable circuits ("mapas") for Classic Racing.
//
// This module is intentionally dependency-free (no Babylon, no DOM) so it can be
// imported by the node simulation harness, by mapLayout.ts, by worldMap.ts and by
// the menu UI alike.
//
// The active map is resolved ONCE when `mapLayout.ts` is first evaluated:
//   1. `globalThis.__CLASSIC_RACING_MAP__` (programmatic override, used by the node
//      harness: `globalThis.__CLASSIC_RACING_MAP__ = 'desert'` BEFORE importing mapLayout)
//   2. `localStorage['classic_racing_map_v1']` (persisted selection from the menu)
//   3. default `'coast'` ("Costa da Serra")
//
// Switching maps at runtime requires a page reload: mapLayout.ts builds the
// arc-length tables, waypoints, road grid and terrain functions in-place at module
// load so every importer keeps sharing the same arrays/refs.

export type MapId = 'coast' | 'desert' | 'alpine';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface MapCircuitPoint {
  x: number;
  z: number;
}

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface MapWaterDef {
  kind: 'bay' | 'oasis' | 'lake';
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface MapSectorDef {
  /** 0..1 progress along the lap measured from the start/finish line */
  progress: number;
  title: string;
  subtitle: string;
  color: string;
}

export interface MapDef {
  id: MapId;
  name: string;
  subtitle: string;
  description: string;
  theme: 'coast' | 'desert' | 'alpine';
  /** Catmull-Rom control points of the closed circuit (first point = start straight entry, heading +Z) */
  circuitPoints: Vec3[];
  /** Playable bounds (car clamp + menu previews) */
  bounds: MapBounds;
  /** Minimap raster window (world units) and decorative water path in minimap SVG space */
  minimap: MapBounds & { bayPath: string };
  /** Whether the arched bay bridge exists on this circuit */
  hasBridge: boolean;
  water: MapWaterDef;
  /** Start gantry subtitle */
  startBannerSubtitle: string;
  /** Sector gantries placed at progress values (0..1 from the finish line) */
  sectors: ReadonlyArray<MapSectorDef>;
  /** Palette hints for menu cards / HUD accents (AGENT 2) */
  ui: {
    accent: string;
    accentSoft: string;
    sky: string;
    chip: string;
  };
}

export const MAP_STORAGE_KEY = 'classic_racing_map_v1';
export const DEFAULT_MAP_ID: MapId = 'coast';
export const MAP_IDS: ReadonlyArray<MapId> = ['coast', 'desert', 'alpine'];

const COAST_CIRCUIT: MapCircuitPoint[] = [
  { x: 0, z: -135 },
  { x: 0, z: 0 },
  { x: 0, z: 155 },
  { x: -42, z: 270 },   // Sweeping Turn 1 Left
  { x: -168, z: 305 },  // West Chicane
  { x: -238, z: 408 },  // NW Hairpin
  { x: -145, z: 498 },  // NW Ridge Climb
  { x: -12, z: 445 },   // Fast Canyon S-Bend
  { x: 98, z: 522 },    // Serra Summit Entry
  { x: 235, z: 505 },   // Serra Summit Apex (Mirante)
  { x: 318, z: 405 },   // Downhill Switchback Right
  { x: 242, z: 302 },   // Canyon Hairpin Left
  { x: 388, z: 258 },   // Double-Apex Sweeper
  { x: 518, z: 326 },   // East Ridge Hairpin
  { x: 568, z: 195 },   // Coastal Descent
  { x: 486, z: 82 },    // Coastal S-Bend Entry
  { x: 534, z: -10 },   // Bridge Approach Curve
  { x: 522, z: -56 },   // Coastal Arch Bridge North Entrance
  { x: 518, z: -140 },  // Coastal Arch Bridge Center over Bay Channel
  { x: 514, z: -224 },  // Coastal Arch Bridge South Exit
  { x: 462, z: -335 },  // Fast South Sweeper
  { x: 322, z: -372 },  // South Chicane Entry
  { x: 235, z: -285 },  // Technical South Apex
  { x: 135, z: -398 },  // South Hairpin
  { x: 22, z: -428 },   // Long Carousel
  { x: -105, z: -345 }, // West South-Loop Apex
  { x: -52, z: -225 },  // Final Sweeper onto Pit Straight
];

// "Cânion Vermelho" — 30 control points, ~3.35 km clockwise desert circuit.
// Shares the start/finish straight (x = 0, z -135..+155, heading +Z) with Costa da Serra so
// the pit complex, start gantry, grandstands, control tower and car spawn stay untouched.
// Features: double-apex sweeper (NW), fast chicane (north straight), long east straight,
// canyon S-bends, technical 180° hairpin around a sandstone mesa, ~335 m final straight.
const DESERT_CIRCUIT: MapCircuitPoint[] = [
  { x: 0, z: -135 },
  { x: 0, z: 0 },
  { x: 0, z: 155 },
  { x: 0, z: 331 },
  { x: 33, z: 549 },    // T1 Double-Apex Sweeper (left, NW)
  { x: 86, z: 574 },
  { x: 326, z: 563 },   // North straight + fast chicane
  { x: 365, z: 575 },
  { x: 404, z: 587 },
  { x: 485, z: 575 },
  { x: 590, z: 548 },   // T2 Mesa Sweeper (right, NE)
  { x: 615, z: 485 },
  { x: 615, z: 155 },   // Long east straight ("Reta das Mesas")
  { x: 601, z: 65 },    // Canyon S-Bends (right side)
  { x: 629, z: -115 },
  { x: 615, z: -205 },  // T3 South-East Sweeper (right)
  { x: 588, z: -370 },
  { x: 525, z: -395 },
  { x: 334, z: -381 },  // Hairpin finger entry
  { x: 309, z: -329 },
  { x: 309, z: -231 },  // T4 Hairpin around the sandstone mesa
  { x: 292, z: -185 },
  { x: 241, z: -163 },
  { x: 205, z: -173 },
  { x: 173, z: -231 },
  { x: 173, z: -336 },  // Hairpin exit
  { x: 80, z: -395 },   // T5 Final corner onto the sunset straight
  { x: 21, z: -369 },
  { x: 0, z: -315 },
  { x: 0, z: -225 },    // ~335 m final straight back to (0,-135)
];

// "Pico Glacial" — 27 control points, ~3.64 km alpine winter circuit (clockwise, counter-clockwise?)
// "Pico Glacial" — 27 control points, ~3.64 km alpine winter circuit (clockwise).
// Shares the start/finish straight (x = 0, z -135..+155, heading +Z) with the other maps.
// Features: double-apex sweeper T1, valley esses, mountain hairpin (Pico), fast S-bends descent,
// SE sweeper, south esses, SW mountain hook and final sweeper onto the pit straight.
const ALPINE_CIRCUIT: MapCircuitPoint[] = [
  { x: 0, z: -135 },   // Reta de largada compartilhada (x = 0, z -135 -> +155, heading +Z)
  { x: 0, z: 0 },
  { x: 0, z: 155 },
  { x: 38, z: 250 },   // T1 — sweeper direito de dupla ápice (subida do vale)
  { x: 137, z: 328 },
  { x: 216, z: 318 },
  { x: 331, z: 400 },   // Esses do vale
  { x: 463, z: 355 },
  { x: 498, z: 379 },   // Entrada do hairpin de montanha
  { x: 482, z: 524 },   // Hairpin do Pico (180° em volta do rochedo)
  { x: 524, z: 558 },
  { x: 603, z: 516 },
  { x: 548, z: 232 },   // Descida leste — S-bends rápidos
  { x: 594, z: 151 },
  { x: 546, z: -20 },
  { x: 579, z: -90 },
  { x: 519, z: -245 },
  { x: 505, z: -362 },   // T4 — sweeper sudeste
  { x: 348, z: -431 },
  { x: 219, z: -373 },   // Esses do sul
  { x: 127, z: -403 },
  { x: -29, z: -306 },   // Emenda técnica para a curva SW
  { x: -224, z: -423 },   // SW — gancho de montanha
  { x: -334, z: -363 },
  { x: -352, z: -288 },
  { x: -286, z: -212 },
  { x: -35, z: -221 },   // Curva final para a reta de largada
];

export const MAPS: Record<MapId, MapDef> = {
  coast: {
    id: 'coast',
    name: 'Costa da Serra',
    subtitle: 'Serra, baía e pôr do sol',
    description:
      'O clássico da casa: reta de largada na pit lane, serra sinuosa ao norte, ponte arqueada sobre a baía e o mirante florestal. Circuito de ~3,4 km.',
    theme: 'coast',
    circuitPoints: COAST_CIRCUIT.map((p) => ({ x: p.x, y: 0, z: p.z })),
    bounds: { minX: -360, maxX: 690, minZ: -540, maxZ: 630 },
    minimap: { minX: -295, maxX: 625, minZ: -485, maxZ: 580, bayPath: 'M 380 68 Q 505 52 625 68 L 625 212 Q 505 228 380 208 Q 345 140 380 68 Z' },
    hasBridge: true,
    water: { kind: 'bay', x: 520, z: -140, width: 380, depth: 225 },
    startBannerSubtitle: 'LARGADA · CIRCUITO 3.7 KM',
    sectors: [],
    ui: { accent: '#2f8f6b', accentSoft: '#7fd3b0', sky: '#f6a46b', chip: 'COSTEIRO' },
  },
  desert: {
    id: 'desert',
    name: 'Cânion Vermelho',
    subtitle: 'Mesas vermelhas, oásis e retas de tirar o fôlego',
    description:
      'Mesas de arenito, dunas e um oásis no miolo do traçado. Sweeper de dupla ápice, chicane rápida, S-bends de cânion, hairpin em volta de uma mesa rochosa e a reta final ao pôr do sol. Circuito de ~3,35 km.',
    theme: 'desert',
    circuitPoints: DESERT_CIRCUIT.map((p) => ({ x: p.x, y: 0, z: p.z })),
    bounds: { minX: -360, maxX: 690, minZ: -540, maxZ: 645 },
    minimap: {
      minX: -45,
      maxX: 662,
      minZ: -440,
      maxZ: 632,
      bayPath: 'M 185 -330 Q 245 -358 305 -330 Q 330 -300 305 -270 Q 245 -242 185 -270 Q 160 -300 185 -330 Z',
    },
    hasBridge: false,
    water: { kind: 'oasis', x: 245, z: 300, width: 120, depth: 78 },
    startBannerSubtitle: 'LARGADA · CIRCUITO 3.3 KM',
    sectors: [
      { progress: 0.09, title: 'SETOR 1 · SWEEPER DAS DUNAS', subtitle: 'DUPLA ÁPICE · ARENITO', color: '#9a3412' },
      { progress: 0.52, title: 'SETOR 2 · S-BENDS DO CÂNION', subtitle: 'TRECHO TÉCNICO · MESAS', color: '#7c2d12' },
      { progress: 0.82, title: 'SETOR 3 · HAIRPIN DA MESA', subtitle: 'CURVA TÉCNICA · OÁSIS', color: '#14532d' },
    ],
    ui: { accent: '#c2693f', accentSoft: '#e8b072', sky: '#f4b26d', chip: 'DESÉRTICO' },
  },
  alpine: {
    id: 'alpine',
    name: 'Pico Glacial',
    subtitle: 'Neve, lago congelado e chalés nos Alpes',
    description:
      'Um circuito alpino de inverno: picos glaciais cobertos de neve, lago congelado com patinação e chalés de telhado branco sob o alpenglow rosado. Esses de montanha, hairpins e sweepers gelados para ~3,5 km de adrenalina no frio.',
    theme: 'alpine',
    circuitPoints: ALPINE_CIRCUIT.map((p) => ({ x: p.x, y: 0, z: p.z })),
    bounds: { minX: -430, maxX: 690, minZ: -540, maxZ: 630 },
    minimap: {
      minX: -395,
      maxX: 625,
      minZ: -485,
      maxZ: 580,
      bayPath: 'M 120 -260 Q 195 -300 270 -260 Q 305 -215 270 -170 Q 195 -130 120 -170 Q 85 -215 120 -260 Z',
    },
    hasBridge: false,
    water: { kind: 'lake', x: 195, z: 215, width: 130, depth: 80 },
    startBannerSubtitle: 'LARGADA · CIRCUITO 3.5 KM',
    sectors: [
      { progress: 0.34, title: 'SETOR 1 · DESCIDA GLACIAL', subtitle: 'RETA LESTE · LAGO CONGELADO', color: '#1e3a8a' },
      { progress: 0.68, title: 'SETOR 2 · ESSES DO SUL', subtitle: 'VALE NEVADO · CURVAS RÁPIDAS', color: '#0f4c5c' },
      { progress: 0.90, title: 'SETOR 3 · RETA DA ESTÂNCIA', subtitle: 'CHEGADA · PICO GLACIAL', color: '#1e40af' },
    ],
    ui: { accent: '#4a86b8', accentSoft: '#bfe0f5', sky: '#f2b6c4', chip: 'ALPINO' },
  },
};

export function isValidMapId(value: unknown): value is MapId {
  return value === 'coast' || value === 'desert' || value === 'alpine';
}

function readOverride(): MapId | null {
  try {
    const g = globalThis as unknown as { __CLASSIC_RACING_MAP__?: unknown };
    if (isValidMapId(g.__CLASSIC_RACING_MAP__)) return g.__CLASSIC_RACING_MAP__;
  } catch {
    // ignore
  }
  return null;
}

function readStored(): MapId | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(MAP_STORAGE_KEY);
    return isValidMapId(raw) ? raw : null;
  } catch {
    return null;
  }
}

let cachedActiveMapId: MapId | null = null;

/** Active map id (override > localStorage > default). Cached after first read. */
export function getActiveMapId(): MapId {
  if (cachedActiveMapId) return cachedActiveMapId;
  cachedActiveMapId = readOverride() ?? readStored() ?? DEFAULT_MAP_ID;
  return cachedActiveMapId;
}

/**
 * Persists the selected map and updates the in-memory cache.
 * NOTE: mapLayout.ts builds all geometry tables at module load, so a full page
 * reload is required for the new circuit to take effect in a running session.
 */
export function setActiveMapId(id: MapId): void {
  if (!isValidMapId(id)) return;
  cachedActiveMapId = id;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MAP_STORAGE_KEY, id);
  } catch {
    // storage unavailable (private mode / node): keep the in-memory selection only
  }
  // Programmatic override must not silently win over an explicit user choice.
  try {
    const g = globalThis as unknown as { __CLASSIC_RACING_MAP__?: unknown };
    if (isValidMapId(g.__CLASSIC_RACING_MAP__) && g.__CLASSIC_RACING_MAP__ !== id) {
      g.__CLASSIC_RACING_MAP__ = id;
    }
  } catch {
    // ignore
  }
}

export function getActiveMapDef(): MapDef {
  return MAPS[getActiveMapId()];
}

/** @deprecated use getActiveMapDef() */
export const getActiveMap = getActiveMapDef;

export function getMapDef(id: MapId): MapDef {
  return MAPS[id] ?? MAPS[DEFAULT_MAP_ID];
}

/** Resets the module cache (tests/harness only). */
export function __resetActiveMapCacheForTests(): void {
  cachedActiveMapId = null;
}
