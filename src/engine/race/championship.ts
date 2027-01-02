/**
 * Campeonato por classe (A / B / C) — lógica pura, persistência e sorteio de adversários.
 *
 * - 3 rodadas, uma em cada circuito (Costa da Serra → Cânion Vermelho → Pico Glacial).
 * - Cada rodada sorteia 4 adversários (pilotos fixos #1–#4) entre os carros da MESMA classe
 *   do jogador, sem repetir carro na rodada e excluindo o carro do jogador.
 * - Pontuação por posição na corrida: 10-7-5-3-2-1 (até 6 carros; usamos as 5 primeiras
 *   posições porque o grid tem jogador + 4 NPCs) + 1 ponto para a volta mais rápida.
 * - O estado é salvo em localStorage e sobrevive aos reloads usados para trocar de circuito.
 */
import {
  CAR_SPECS,
  type CarModelId,
  type RaceStandingEntry,
} from '../vehicles/vehicleSpecs';
import {
  CAR_CLASSES,
  CAR_CLASS_ORDER,
  getCarClass,
  getCarsInClass,
  type CarClassId,
} from '../vehicles/carClasses';
import { MAPS, type MapId } from '../world/mapDefs';
import { NPC_SPECS } from './npcRacers';

export type ChampionshipClassId = CarClassId;
export type ChampionshipDriverId = 'player' | 'npc-1' | 'npc-2' | 'npc-3' | 'npc-4';

export interface ChampionshipRoundNpc {
  npcId: number;
  driverName: string;
  colorHex: string;
  carId: CarModelId;
}

export interface ChampionshipRoundResultEntry {
  driverId: ChampionshipDriverId;
  driverName: string;
  carId: CarModelId;
  position: number;
  points: number;
  fastestLapBonus: number;
  totalPoints: number;
}

export interface ChampionshipRoundState {
  roundIndex: number;
  mapId: MapId;
  circuitName: string;
  npcLineup: ChampionshipRoundNpc[];
  completed: boolean;
  results: ChampionshipRoundResultEntry[];
}

export interface ChampionshipStandingRow {
  driverId: ChampionshipDriverId;
  driverName: string;
  isPlayer: boolean;
  carId: CarModelId;
  points: number;
  wins: number;
  podiums: number;
  fastestLaps: number;
  bestFinish: number;
  /** Carros usados pelo piloto em cada rodada já concluída (para exibir no histórico). */
  carByRound: Array<CarModelId | null>;
}

export interface ChampionshipState {
  version: 1;
  classId: ChampionshipClassId;
  playerCarId: CarModelId;
  status: 'active' | 'completed';
  /** Índice (0-based) da rodada atual / próxima rodada a disputar. */
  currentRound: number;
  rounds: ChampionshipRoundState[];
  standings: ChampionshipStandingRow[];
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

export const CHAMPIONSHIP_STORAGE_KEY = 'classic_racing_championship_v1';
export const RACE_AUTOSTART_KEY = 'classic_racing_race_autostart_v1';
export const CHAMPIONSHIP_POINTS: readonly number[] = [10, 7, 5, 3, 2, 1];
export const FASTEST_LAP_BONUS = 1;
export const CHAMPIONSHIP_ROUND_MAPS: readonly MapId[] = ['coast', 'desert', 'alpine'];
export const CHAMPIONSHIP_ROUND_COUNT = CHAMPIONSHIP_ROUND_MAPS.length;
export const CHAMPIONSHIP_NPC_COUNT = 4;

export type RaceAutoStartMode = 'championship' | 'quick';

const DRIVER_IDS: readonly ChampionshipDriverId[] = ['player', 'npc-1', 'npc-2', 'npc-3', 'npc-4'];

function npcDriverId(npcId: number): ChampionshipDriverId {
  return `npc-${npcId}` as ChampionshipDriverId;
}

function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** Carros que conseguem ser instanciados como NPC (precisam de GLB; buggy/flat6 são procedurais). */
export function isCarEligibleForNpc(carId: CarModelId): boolean {
  return Boolean(CAR_SPECS[carId]?.glbPath);
}

/** Sorteia N carros distintos da classe, excluindo o carro do jogador quando possível. */
export function drawClassNpcCars(
  classId: ChampionshipClassId,
  playerCarId: CarModelId,
  count = CHAMPIONSHIP_NPC_COUNT,
): CarModelId[] {
  const inClass = getCarsInClass(classId).filter(isCarEligibleForNpc);
  let pool = inClass.filter((id) => id !== playerCarId);
  if (pool.length < count) {
    // Fallback raro: completa com qualquer carro elegível da classe (inclusive o do jogador).
    const used = new Set(pool);
    for (const id of inClass) {
      if (pool.length >= count) break;
      if (!used.has(id)) {
        pool.push(id);
        used.add(id);
      }
    }
  }
  const picked = shuffle(pool).slice(0, count);
  return picked;
}

function makeRoundLineup(
  classId: ChampionshipClassId,
  playerCarId: CarModelId,
): ChampionshipRoundNpc[] {
  const cars = drawClassNpcCars(classId, playerCarId, CHAMPIONSHIP_NPC_COUNT);
  return NPC_SPECS.map((spec, idx) => ({
    npcId: spec.id,
    driverName: spec.name,
    colorHex: spec.cssHex,
    carId: cars[idx % Math.max(1, cars.length)] ?? getCarsInClass(classId)[0],
  }));
}

function makeInitialStandings(playerCarId: CarModelId): ChampionshipStandingRow[] {
  const rows: ChampionshipStandingRow[] = [];
  for (const spec of NPC_SPECS) {
    rows.push({
      driverId: npcDriverId(spec.id),
      driverName: spec.name,
      isPlayer: false,
      carId: playerCarId,
      points: 0,
      wins: 0,
      podiums: 0,
      fastestLaps: 0,
      bestFinish: 0,
      carByRound: [null, null, null],
    });
  }
  rows.unshift({
    driverId: 'player',
    driverName: 'Você',
    isPlayer: true,
    carId: playerCarId,
    points: 0,
    wins: 0,
    podiums: 0,
    fastestLaps: 0,
    bestFinish: 0,
    carByRound: [null, null, null],
  });
  return rows;
}

/** Cria um novo campeonato para a classe escolhida. */
export function createChampionship(
  classId: ChampionshipClassId,
  playerCarId: CarModelId,
): ChampionshipState {
  const classCars = getCarsInClass(classId);
  const carInClass = classCars.includes(playerCarId) ? playerCarId : (classCars[0] ?? playerCarId);
  const now = Date.now();
  const rounds: ChampionshipRoundState[] = CHAMPIONSHIP_ROUND_MAPS.map((mapId, roundIndex) => ({
    roundIndex,
    mapId,
    circuitName: MAPS[mapId].name,
    npcLineup: makeRoundLineup(classId, carInClass),
    completed: false,
    results: [],
  }));
  // O carro inicial de cada piloto NPC já reflete a linha de largada sorteada da 1ª rodada.
  const standings = makeInitialStandings(carInClass);
  for (const npc of rounds[0]?.npcLineup ?? []) {
    const row = standings.find((r) => r.driverId === npcDriverId(npc.npcId));
    if (row) row.carId = npc.carId;
  }
  return {
    version: 1,
    classId,
    playerCarId: carInClass,
    status: 'active',
    currentRound: 0,
    rounds,
    standings,
    createdAt: now,
    updatedAt: now,
  };
}

export function cloneChampionship(state: ChampionshipState): ChampionshipState {
  return JSON.parse(JSON.stringify(state)) as ChampionshipState;
}

export function getCurrentRound(state: ChampionshipState): ChampionshipRoundState | null {
  if (state.status === 'completed') return null;
  return state.rounds[state.currentRound] ?? null;
}

/** Ordena a tabela: pontos ↓, vitórias ↓, melhor colocação ↑, nome. */
export function sortStandings(
  rows: readonly ChampionshipStandingRow[],
): ChampionshipStandingRow[] {
  return [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const aBest = a.bestFinish > 0 ? a.bestFinish : 99;
    const bBest = b.bestFinish > 0 ? b.bestFinish : 99;
    if (aBest !== bBest) return aBest - bBest;
    if (a.isPlayer !== b.isPlayer) return a.isPlayer ? -1 : 1;
    return a.driverName.localeCompare(b.driverName);
  });
}

export function getChampionshipLeader(state: ChampionshipState): ChampionshipStandingRow | null {
  return sortStandings(state.standings)[0] ?? null;
}

/**
 * Registra o resultado da rodada atual a partir do snapshot de chegada do jogo.
 * Idempotente: se a rodada atual já foi concluída, devolve o mesmo estado.
 */
export function recordChampionshipRound(
  state: ChampionshipState,
  standings: readonly RaceStandingEntry[],
  fallbackFastestLapPlayer = false,
): ChampionshipState {
  if (state.status !== 'active') return state;
  const round = state.rounds[state.currentRound];
  if (!round || round.completed) return state;
  if (!standings || standings.length === 0) return state;

  const next = cloneChampionship(state);
  const nextRound = next.rounds[next.currentRound];

  const ordered = [...standings].sort((a, b) => a.position - b.position);
  // Mapa nome do piloto NPC → driverId (fallback por ordem de chegada se o nome divergir).
  const npcByName = new Map<string, ChampionshipDriverId>();
  for (const npc of nextRound.npcLineup) {
    npcByName.set(npc.driverName, npcDriverId(npc.npcId));
  }
  const nonPlayerIds = nextRound.npcLineup.map((n) => npcDriverId(n.npcId));
  let npcOrderCursor = 0;
  const usedNpcIds = new Set<ChampionshipDriverId>();
  const entryDriver = new Map<RaceStandingEntry, ChampionshipDriverId>();
  for (const entry of ordered) {
    if (entry.isPlayer) {
      entryDriver.set(entry, 'player');
      continue;
    }
    let id = npcByName.get(entry.name);
    if (!id || usedNpcIds.has(id)) {
      while (npcOrderCursor < nonPlayerIds.length && usedNpcIds.has(nonPlayerIds[npcOrderCursor])) {
        npcOrderCursor++;
      }
      id = nonPlayerIds[npcOrderCursor] ?? nonPlayerIds[0];
      if (npcOrderCursor < nonPlayerIds.length) npcOrderCursor++;
    }
    usedNpcIds.add(id);
    entryDriver.set(entry, id);
  }

  // Volta mais rápida: menor bestLapMs válido; fallback para o jogador se o snapshot não trouxe tempos.
  let fastestEntry: RaceStandingEntry | null = null;
  for (const entry of ordered) {
    if (entry.bestLapMs === undefined || !Number.isFinite(entry.bestLapMs) || entry.bestLapMs <= 0) {
      continue;
    }
    if (!fastestEntry || entry.bestLapMs < (fastestEntry.bestLapMs as number)) fastestEntry = entry;
  }
  let fastestDriverId: ChampionshipDriverId | null = fastestEntry
    ? (entryDriver.get(fastestEntry) ?? null)
    : null;
  if (!fastestDriverId && fallbackFastestLapPlayer) fastestDriverId = 'player';

  const results: ChampionshipRoundResultEntry[] = [];
  for (const entry of ordered) {
    const driverId = entryDriver.get(entry);
    if (!driverId) continue;
    const row = next.standings.find((r) => r.driverId === driverId);
    const position = entry.position;
    const points = CHAMPIONSHIP_POINTS[position - 1] ?? 0;
    const fastestLapBonus = driverId === fastestDriverId ? FASTEST_LAP_BONUS : 0;
    const carId = entry.isPlayer
      ? next.playerCarId
      : (nextRound.npcLineup.find((n) => npcDriverId(n.npcId) === driverId)?.carId ??
        next.playerCarId);
    results.push({
      driverId,
      driverName: row?.driverName ?? (entry.isPlayer ? 'Você' : entry.name),
      carId,
      position,
      points,
      fastestLapBonus,
      totalPoints: points + fastestLapBonus,
    });
    if (row) {
      row.points += points + fastestLapBonus;
      if (position === 1) row.wins += 1;
      if (position <= 3) row.podiums += 1;
      if (fastestLapBonus > 0) row.fastestLaps += 1;
      if (row.bestFinish === 0 || position < row.bestFinish) row.bestFinish = position;
      row.carByRound[next.currentRound] = carId;
      if (!row.isPlayer) row.carId = carId;
    }
  }
  nextRound.results = results;
  nextRound.completed = true;
  next.updatedAt = Date.now();

  const nextOpenRound = next.rounds.findIndex((r) => !r.completed);
  if (nextOpenRound === -1) {
    next.status = 'completed';
    next.completedAt = next.updatedAt;
  } else {
    next.currentRound = nextOpenRound;
    // Atualiza o carro atual dos NPCs para a próxima rodada (informativo no painel).
    const upcoming = next.rounds[nextOpenRound];
    for (const npc of upcoming.npcLineup) {
      const row = next.standings.find((r) => r.driverId === npcDriverId(npc.npcId));
      if (row) row.carId = npc.carId;
    }
  }
  return next;
}

/* -------------------------------------------------------------------------- */
/*                              Persistência                                  */
/* -------------------------------------------------------------------------- */

function isValidChampionship(raw: unknown): raw is ChampionshipState {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<ChampionshipState>;
  if (obj.version !== 1) return false;
  if (obj.classId !== 'A' && obj.classId !== 'B' && obj.classId !== 'C') return false;
  if (typeof obj.playerCarId !== 'string' || !(obj.playerCarId in CAR_SPECS)) return false;
  if (getCarClass(obj.playerCarId) !== obj.classId) return false;
  if (obj.status !== 'active' && obj.status !== 'completed') return false;
  if (!Array.isArray(obj.rounds) || obj.rounds.length !== CHAMPIONSHIP_ROUND_COUNT) return false;
  if (!Array.isArray(obj.standings) || obj.standings.length < 1) return false;
  if (typeof obj.currentRound !== 'number' || obj.currentRound < 0 || obj.currentRound > 2) {
    return false;
  }
  for (const round of obj.rounds) {
    if (!round || typeof round !== 'object') return false;
    if (!Array.isArray(round.npcLineup) || round.npcLineup.length !== CHAMPIONSHIP_NPC_COUNT) {
      return false;
    }
    for (const npc of round.npcLineup) {
      if (!npc || typeof npc.carId !== 'string' || !(npc.carId in CAR_SPECS)) return false;
      if (getCarClass(npc.carId) !== obj.classId) return false;
    }
  }
  for (const row of obj.standings) {
    if (!row || typeof row.points !== 'number' || typeof row.driverId !== 'string') return false;
  }
  return true;
}

export function loadChampionship(): ChampionshipState | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(CHAMPIONSHIP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isValidChampionship(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveChampionship(state: ChampionshipState | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!state) {
      window.localStorage.removeItem(CHAMPIONSHIP_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(CHAMPIONSHIP_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage indisponível: mantém apenas em memória
  }
}

export function clearChampionship(): void {
  saveChampionship(null);
}

export function setRaceAutoStart(mode: RaceAutoStartMode): void {
  try {
    window.sessionStorage.setItem(RACE_AUTOSTART_KEY, mode);
  } catch {
    // ignore
  }
}

export function peekRaceAutoStart(): RaceAutoStartMode | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(RACE_AUTOSTART_KEY);
    return raw === 'championship' || raw === 'quick' ? raw : null;
  } catch {
    return null;
  }
}

export function consumeRaceAutoStart(): RaceAutoStartMode | null {
  const mode = peekRaceAutoStart();
  try {
    window.sessionStorage.removeItem(RACE_AUTOSTART_KEY);
  } catch {
    // ignore
  }
  return mode;
}

/** Lista de pilotos de um campeonato (para debug/UI). */
export function getChampionshipDriverIds(): readonly ChampionshipDriverId[] {
  return DRIVER_IDS;
}

export function getClassChampionshipSummary(classId: ChampionshipClassId): string {
  const meta = CAR_CLASSES[classId];
  const count = getCarsInClass(classId).length;
  return `${meta.label} · ${count} carros · ${CHAMPIONSHIP_ROUND_COUNT} rodadas`;
}

/** Nomes das classes em ordem (A, B, C). */
export const CHAMPIONSHIP_CLASSES = CAR_CLASS_ORDER;
