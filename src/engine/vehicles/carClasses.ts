/**
 * Escalonamento de desempenho e classes (A / B / C) dos carros do jogo.
 *
 * O índice (0–100) é derivado DIRETAMENTE das specs de física de cada carro em
 * `CAR_SPECS` — nada de valores "na mão". Fórmula (pesos entre parênteses):
 *
 *   Índice = 100 × (
 *     0.30 × SpeedScore   → velocidade máxima teórica (última marcha × 3,6), faixa 170–275 km/h
 *     0.30 × AccelScore   → tempo 0–160 km/h simulado com o mesmo modelo do jogo: curva de
 *                           torque por perfil de motor, trocas automáticas do modo esporte
 *                           (torqueMult 1.15, topSpeedScale 0.95, cooldown 0.28 s, corte 0.05 s)
 *                           e arrasto aerodinâmico Cd·A = 0,70 m² dividido pela massa.
 *                           Faixa de pontuação: 5,5 s → 0 e 2,9 s → 1.
 *     0.22 × GripScore    → aderência lateral (0,65 × peakLatAccel.sport + 0,35 × normal),
 *                           faixa 19–26,5 m/s². A frenagem usa a mesma força/ABS para todos
 *                           os carros (limitada por peakLatAccel), então já entra por aqui.
 *     0.09 × AgilityScore → resposta de guinada: massa / yawInertia (menor inércia relativa =
 *                           carro mais ágil), faixa 0,42–0,58.
 *     0.05 × LaunchScore  → tração de largada: torque de 1ª marcha (curva a 15% do giro)
 *                           normalizado pela massa, faixa 8–15 (N·m/kg × 1000).
 *     0.04 × OffRoadScore → offRoadRetention / 0,78 (estabilidade fora da pista / zebras).
 *   )
 *
 * As classes são um corte limpo do ranking dos 40 carros: A = 8 melhores, B = 12
 * intermediários, C = 20 restantes (o Fairheaven LT '80 entra em 22º, índice 46,2, na C
 * entre o Muscle (21º, 46,6) e o Sanremo (23º, 46,1); as vagas extras de B absorvem o Coupe '33 Hot Rod #3,
 * o Doutrive, o APX e o Trinity sem mudar a classe de nenhum existente — hotrod33 entra em
 * 9º na B (índice 60,3) e o Phoenix segue na B em 20º; o Carter '98 entra na C, também sem
 * alterar a classe de ninguém). As
 * duas cópias PS2-HD têm física idêntica aos originais e caem na mesma classe deles
 * (goblin_ps2 na A logo após o goblin; palomino_ps2 na C logo após o palomino).
 * O Trinity '03 (sedã esportivo americano V8 4.6 RWD, 1.560 kg) entra em 13º na B,
 * entre o APX '70 (12º) e o Lasley (14º); Hotrod (15º), Duntov (16º), Doutrive '78
 * (picape esportiva V8 RWD anos 70, 1.520 kg, 17º) e Hatch (18º) completam a B, e o
 * Phoenix (19º) fecha a B à frente do Muscle (20º), Sanremo (21º) e Shvan 92 Custom
 * (van custom V8 de rua, 22º), seguido pelo Bokaroo '67 (4x4 off-road clássico, 23º) e
 * pelo Conquer '89 Pickup (picape V8 RWD anos 80, 1.680 kg, 24º); o Palomino Special '67
 * fica em 25º e sua cópia PS2 em 26º. O Eugene MK6 '65 (SUV 4x4 clássico) fica em 27º,
 * seguido pelo Fairheaven SW '80 (28º), Lightbody Lifted '85 (29º), Sialia SW (30º), pelo
 * Carter '98 (sedã V6 3.0 FWD 1998, 1.500 kg, 35º), Negotiator '80 (sedã americano V8 5.0
 * RWD, 1.650 kg, 36º), Kiri (37º), Shvan '92 (van de painel V8 RWD anos 90, 1.950 kg, 38º),
 * Milano (39º), e o Shvan 92 Traveller (van/motorhome V8 anos 90) fecha a C em 40º.
 * Cada classe mistura tipos (esportivos, clássicos,
 * off-road, hatches, picape, SUV, vans e van/motorhome etc.).
 */
import { CAR_SPECS, type CarModelId, type VehicleSpec } from './vehicleSpecs';

export type CarClassId = 'A' | 'B' | 'C';

export interface CarClassMeta {
  id: CarClassId;
  /** Rótulo curto: "Classe A" */
  label: string;
  /** Nome temático da classe */
  name: string;
  /** Cor de destaque (hex) usada em badges/realces */
  color: string;
  /** Cor suave para fundos */
  softColor: string;
  /** Descrição curta do perfil da classe */
  description: string;
}

export const CAR_CLASS_ORDER: readonly CarClassId[] = ['A', 'B', 'C'];

export const CAR_CLASSES: Record<CarClassId, CarClassMeta> = {
  A: {
    id: 'A',
    label: 'Classe A',
    name: 'Supercarros & Esportivos',
    color: '#fbbf24',
    softColor: 'rgba(251, 191, 36, 0.16)',
    description:
      'Os 8 carros mais rápidos do grid: altíssima velocidade, aceleração forte e muito grip de pista.',
  },
  B: {
    id: 'B',
    label: 'Classe B',
    name: 'Esportivos Médios & Clássicos',
    color: '#38bdf8',
    softColor: 'rgba(56, 189, 248, 0.16)',
    description:
      'Os 12 intermediários: hatches turbo, esportivos de rua, hot rod cupê anos 30, sedã esportivo V8, muscle clássicos, picapes esportivas e o buggy off-road.',
  },
  C: {
    id: 'C',
    label: 'Classe C',
    name: 'Populares & Clássicos de Entrada',
    color: '#34d399',
    softColor: 'rgba(52, 211, 153, 0.16)',
    description:
      'Os 20 carros de entrada: 4x4 off-road e SUVs clássicos, picapes, peruas e vans clássicas, van custom e van/motorhome, muscle clássicos, cupês, táxi hot rod e sedãs de rua — ritmo mais baixo, disputa acirrada.',
  },
};

export interface CarRankingEntry {
  id: CarModelId;
  name: string;
  /** Posição geral no ranking (1 = melhor) */
  position: number;
  /** Índice de desempenho 0–100 */
  index: number;
  classId: CarClassId;
  topSpeedKmh: number;
  /** Tempo 0–160 km/h simulado (s) */
  zeroTo160Sec: number;
  latGripMs2: number;
  latGripG: number;
  massKg: number;
  scores: {
    speed: number;
    accel: number;
    grip: number;
    agility: number;
    launch: number;
    offRoad: number;
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Curva de torque por perfil — espelha `evalV8TorqueCurve` de `carController.ts`. */
function torqueCurve(profile: VehicleSpec['torqueProfile'], rawRatio: number): number {
  const r = Math.max(0.15, Math.min(1.0, rawRatio));
  if (profile === 'buggy_offroad') {
    if (r < 0.42) {
      const t = (r - 0.15) / 0.27;
      return 0.96 + 0.22 * Math.sin(t * Math.PI * 0.5);
    }
    if (r <= 0.74) return 1.18 - 0.06 * ((r - 0.42) / 0.32);
    const t = (r - 0.74) / 0.26;
    return 1.12 - 0.2 * (t * t);
  }
  if (profile === 'rally_turbo') {
    if (r < 0.38) {
      const t = (r - 0.15) / 0.23;
      return 0.82 + 0.22 * Math.sin(t * Math.PI * 0.5);
    }
    if (r <= 0.84) {
      const mid = 1.0 - Math.abs((r - 0.68) / 0.16);
      return 1.06 + 0.09 * Math.max(0, mid);
    }
    const t = (r - 0.84) / 0.16;
    return 1.06 - 0.13 * (t * t);
  }
  if (profile === 'flat6_sport') {
    if (r < 0.5) {
      const t = (r - 0.15) / 0.35;
      return 0.76 + 0.34 * Math.sin(t * Math.PI * 0.5);
    }
    if (r <= 0.88) {
      const mid = 1.0 - Math.abs((r - 0.72) / 0.18);
      return 1.1 + 0.08 * Math.max(0, mid);
    }
    const t = (r - 0.88) / 0.12;
    return 1.1 - 0.1 * (t * t);
  }
  if (profile === 'flat4_classic') {
    if (r < 0.46) {
      const t = (r - 0.15) / 0.31;
      return 0.98 + 0.16 * Math.sin(t * Math.PI * 0.5);
    }
    if (r <= 0.78) return 1.14 - 0.05 * ((r - 0.46) / 0.32);
    const t = (r - 0.78) / 0.22;
    return 1.09 - 0.27 * (t * t);
  }
  // v8_muscle (e fallback)
  if (r < 0.55) {
    const t = (r - 0.15) / 0.4;
    return 0.74 + 0.38 * Math.sin(t * Math.PI * 0.5);
  }
  if (r <= 0.82) {
    const mid = 1.0 - Math.abs((r - 0.685) / 0.135);
    return 1.1 + 0.04 * Math.max(0, mid);
  }
  const t = (r - 0.82) / 0.18;
  return 1.1 - 0.18 * (t * t);
}

/** Cd·A representativo (m²) e constantes do modo esporte (default tuning do jogador). */
const INDEX_CDA = 0.7;
const INDEX_AERO_K = 0.5 * 1.225 * INDEX_CDA;
const INDEX_TOP_SPEED_SCALE = 0.95;
const INDEX_SPORT_TORQUE_MULT = 1.15;
const INDEX_ROLLING_DRAG = 0.28;

/** Simula 0→160 km/h (s) com o mesmo modelo longitudinal do carro no modo esporte. */
function simulateZeroTo160(sp: VehicleSpec): number {
  const gears = sp.gearMaxSpeeds;
  const torques = sp.gearTorque;
  const n = gears.length;
  if (n === 0) return 99;
  const dt = 1 / 240;
  let v = 0;
  let t = 0;
  let gear = 1;
  let shiftCooldown = 0;
  let shiftDip = 0;
  while (t < 30) {
    if (
      shiftCooldown <= 0 &&
      gear < n &&
      v > gears[gear - 1] * INDEX_TOP_SPEED_SCALE * 0.93 * 1.04
    ) {
      gear += 1;
      shiftCooldown = 0.28;
      shiftDip = 0.05;
    }
    let accel = 0;
    if (shiftDip > 0) {
      shiftDip -= dt;
    } else {
      const g = gear - 1;
      const maxGearSpeed = gears[g] * INDEX_TOP_SPEED_SCALE * 1.05;
      const speedRatio = Math.max(0, Math.min(1.04, v / Math.max(1, maxGearSpeed)));
      const rpmRatio = Math.max(0.15, Math.min(1.0, 0.15 + 0.85 * Math.min(1, speedRatio)));
      const limiter =
        g === n - 1 && speedRatio > 0.96 ? Math.max(0, 1 - (speedRatio - 0.96) / 0.045) : 1;
      accel = torques[g] * INDEX_SPORT_TORQUE_MULT * torqueCurve(sp.torqueProfile, rpmRatio) * limiter;
    }
    accel -= (INDEX_AERO_K * v * v) / Math.max(400, sp.mass) + INDEX_ROLLING_DRAG;
    v += accel * dt;
    t += dt;
    if (shiftCooldown > 0) shiftCooldown -= dt;
    if (v * 3.6 >= 160) return t;
  }
  return 30;
}

function buildRanking(): CarRankingEntry[] {
  const entries: CarRankingEntry[] = [];
  for (const id of Object.keys(CAR_SPECS) as CarModelId[]) {
    const sp = CAR_SPECS[id];
    const lastGear = sp.gearMaxSpeeds[sp.gearMaxSpeeds.length - 1] ?? 0;
    const topSpeedKmh = lastGear * 3.6;
    const zeroTo160Sec = simulateZeroTo160(sp);
    const gripRaw = sp.peakLatAccel.sport * 0.65 + sp.peakLatAccel.normal * 0.35;
    const agilityRaw = sp.mass / Math.max(1, sp.yawInertia);
    const launchRaw =
      ((sp.gearTorque[0] ?? 0) * torqueCurve(sp.torqueProfile, 0.15) * 1000) / Math.max(1, sp.mass);
    const offRoadRaw = sp.offRoadRetention;

    const scores = {
      speed: clamp01((topSpeedKmh - 170) / (275 - 170)),
      accel: clamp01((5.5 - zeroTo160Sec) / (5.5 - 2.9)),
      grip: clamp01((gripRaw - 19) / (26.5 - 19)),
      agility: clamp01((agilityRaw - 0.42) / (0.58 - 0.42)),
      launch: clamp01((launchRaw - 8) / (15 - 8)),
      offRoad: clamp01(offRoadRaw / 0.78),
    };
    const index =
      100 *
      (0.3 * scores.speed +
        0.3 * scores.accel +
        0.22 * scores.grip +
        0.09 * scores.agility +
        0.05 * scores.launch +
        0.04 * scores.offRoad);
    entries.push({
      id,
      name: sp.name,
      position: 0,
      index: Math.round(index * 10) / 10,
      classId: 'C',
      topSpeedKmh: Math.round(topSpeedKmh),
      zeroTo160Sec: Math.round(zeroTo160Sec * 100) / 100,
      latGripMs2: Math.round(gripRaw * 10) / 10,
      latGripG: Math.round((gripRaw / 9.81) * 100) / 100,
      massKg: sp.mass,
      scores,
    });
  }
  // Desempate determinístico: índice, depois velocidade máxima, depois id.
  entries.sort(
    (a, b) =>
      b.index - a.index ||
      b.topSpeedKmh - a.topSpeedKmh ||
      a.id.localeCompare(b.id),
  );
  // 40 carros: A = 8, B = 12, C = 20 (hotrod33 em 9º na B; libeccio em 10º, asti em 11º,
  // buggy em 12º, apx em 13º, trinity em 14º, doutrive em 18º e phoenix em 20º fechando a B;
  // muscle em 21º, fairheavenlt em 22º (índice 46,2), sanremo em 23º, canyon em 24º,
  // shvancustom em 25º, conquer em 27º, fairheavensw84 em 30º, fairheavensw80 em 32º,
  // carter em 35º, negotiator em 36º, shvan92 em 38º e shvantraveller em 40º, na C).
  // classBEnd 19 -> 20 absorve o Coupe '33 Hot Rod #3 (índice 60,3) no topo da B sem
  // mudar a classe de nenhum carro existente.
  const classAEnd = 8;
  const classBEnd = 20;
  entries.forEach((entry, i) => {
    entry.position = i + 1;
    entry.classId = i < classAEnd ? 'A' : i < classBEnd ? 'B' : 'C';
  });
  return entries;
}

/** Ranking completo, do melhor para o pior carro. */
export const CAR_RANKING: readonly CarRankingEntry[] = buildRanking();

export const CAR_RANKING_BY_ID: Record<CarModelId, CarRankingEntry> = (() => {
  const map = {} as Record<CarModelId, CarRankingEntry>;
  for (const entry of CAR_RANKING) map[entry.id] = entry;
  return map;
})();

export const CAR_CLASS_BY_ID: Record<CarModelId, CarClassId> = (() => {
  const map = {} as Record<CarModelId, CarClassId>;
  for (const entry of CAR_RANKING) map[entry.id] = entry.classId;
  return map;
})();

/** Carros de cada classe, já ordenados do melhor para o pior. */
export const CARS_BY_CLASS: Record<CarClassId, CarModelId[]> = (() => {
  const out: Record<CarClassId, CarModelId[]> = { A: [], B: [], C: [] };
  for (const entry of CAR_RANKING) out[entry.classId].push(entry.id);
  return out;
})();

export function getCarClass(carId: CarModelId): CarClassId {
  return CAR_CLASS_BY_ID[carId] ?? 'C';
}

export function getCarRankingEntry(carId: CarModelId): CarRankingEntry {
  return CAR_RANKING_BY_ID[carId];
}

export function getCarsInClass(classId: CarClassId): readonly CarModelId[] {
  return CARS_BY_CLASS[classId] ?? [];
}

export function getClassMeta(classId: CarClassId): CarClassMeta {
  return CAR_CLASSES[classId];
}

export function isCarInClass(carId: CarModelId, classId: CarClassId): boolean {
  return CAR_CLASS_BY_ID[carId] === classId;
}
