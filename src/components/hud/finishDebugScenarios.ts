import type { RaceFinishSummary, RaceStandingEntry } from '../../engine/vehicles/carMechanics';

/**
 * Cenários MOCK para QA visual da tela de chegada (somente DEV).
 * Ative com `?finishTest=victoryClose` (ou victoryMid / victoryBig / p2 / p4).
 * Em produção `getFinishDebugScenario()` retorna null e o bundle descarta o ramo.
 */
export interface FinishDebugScenario {
  key: string;
  isVictory: boolean;
  position: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  standings: RaceStandingEntry[];
  finishSummary: RaceFinishSummary;
}

const P = { name: 'Você (Muscle)', colorHex: '#ef4444' };
const N1 = { name: 'Vortex #17', colorHex: '#f97316' };
const N2 = { name: 'Plum Fury #44', colorHex: '#a855f7' };
const N3 = { name: 'Venom #08', colorHex: '#84cc16' };
const N4 = { name: 'Cobalt #23', colorHex: '#3b82f6' };

function entry(
  base: { name: string; colorHex: string },
  position: number,
  totalProgress: number,
  gapMs: number,
  isPlayer: boolean,
  bestLapMs: number,
  finished: boolean,
): RaceStandingEntry {
  return {
    name: base.name,
    colorHex: base.colorHex,
    isPlayer,
    position,
    totalProgress,
    gapMs,
    bestLapMs,
    finished,
  };
}

function victoryScenario(
  key: string,
  marginMs: number,
  totalRaceMs: number,
  bestLapMs: number,
  startPosition: number,
  playerFastest: boolean,
  npcBestLap: number,
): FinishDebugScenario {
  const p1 = entry(P, 1, 3.001, 0, true, bestLapMs, true);
  const p2 = entry(N1, 2, 2.99, marginMs, false, npcBestLap, false);
  const p3 = entry(N2, 3, 2.96, marginMs + 4250, false, npcBestLap + 900, false);
  const p4 = entry(N3, 4, 2.88, marginMs + 11800, false, npcBestLap + 1500, false);
  const p5 = entry(N4, 5, 2.8, marginMs + 20400, false, npcBestLap + 2100, false);
  return {
    key,
    isVictory: true,
    position: 1,
    totalRaceMs,
    bestLapMs,
    standings: [p1, p2, p3, p4, p5],
    finishSummary: {
      startPosition,
      gapToWinnerMs: 0,
      victoryMarginMs: marginMs,
      carsFinished: 1,
      totalLaps: 3,
      totalRacers: 5,
      ledFinalLap: true,
      fastestLapOfRace: playerFastest,
      winnerName: P.name,
    },
  };
}

function defeatScenario(
  key: string,
  position: number,
  gapsByPosition: number[],
  totalRaceMs: number,
  bestLapMs: number,
  startPosition: number,
  fastestLapOfRace: boolean,
): FinishDebugScenario {
  const order = [N1, P, N2, N3, N4];
  const standings: RaceStandingEntry[] = order.map((base, idx) => {
    const pos = idx + 1;
    const isPlayer = base === P;
    return entry(
      base,
      pos,
      Math.max(2.5, 3.05 - idx * 0.03),
      gapsByPosition[idx],
      isPlayer,
      base === P ? bestLapMs : bestLapMs + 350 + idx * 420,
      pos < position,
    );
  });
  const wins = gapsByPosition[0];
  return {
    key,
    isVictory: false,
    position,
    totalRaceMs,
    bestLapMs,
    standings,
    finishSummary: {
      startPosition,
      gapToWinnerMs: Math.max(0, -wins),
      victoryMarginMs: null,
      carsFinished: Math.max(1, position - 1),
      totalLaps: 3,
      totalRacers: 5,
      ledFinalLap: false,
      fastestLapOfRace,
      winnerName: N1.name,
    },
  };
}

const SCENARIOS: Record<string, FinishDebugScenario> = import.meta.env.DEV
  ? {
      victoryClose: victoryScenario('victoryClose', 842, 272418, 86420, 3, true, 86960),
      victoryMid: victoryScenario('victoryMid', 2180, 269900, 87120, 2, true, 88510),
      victoryBig: victoryScenario('victoryBig', 6150, 265100, 85230, 1, false, 85880),
      p2: defeatScenario('p2', 2, [-780, 0, 1820, 9500, 16000], 273201, 86420, 4, true),
      p4: defeatScenario('p4', 4, [-12500, -4300, -2200, 0, 5400], 281600, 88900, 2, false),
    }
  : {};

export function getFinishDebugScenario(): FinishDebugScenario | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const key = params.get('finishTest');
    if (!key) return null;
    return SCENARIOS[key] ?? null;
  } catch {
    return null;
  }
}
