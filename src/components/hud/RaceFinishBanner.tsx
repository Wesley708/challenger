import React from 'react';
import { Check, Clock, Flag, Medal, RotateCcw, Star, Swords, Timer, Trophy } from 'lucide-react';
import type { RaceFinishSummary, RaceStandingEntry } from '../../engine/vehicles/carMechanics';
import './raceFinishBanner.css';

/* -------------------------------------------------------------------------- */
/*                              Formatação pt-BR                              */
/* -------------------------------------------------------------------------- */

/** Gap relativo ao jogador com sinal: '+0,842 s' (<1 s), '+5,1 s' (<10 s), '+12 s'. */
export function formatFinishGap(ms: number): string {
  const abs = Math.max(0, Math.abs(ms));
  const sign = ms < 0 ? '-' : '+';
  if (abs < 999.5) return `${sign}${(abs / 1000).toFixed(3).replace('.', ',')} s`;
  if (abs < 9999.5) return `${sign}${(abs / 1000).toFixed(1).replace('.', ',')} s`;
  return `${sign}${Math.round(abs / 1000)} s`;
}

/** Gap curto para frases: '0,84 s' (<1 s), '5,1 s' (<10 s), '12 s'. */
export function formatGapShort(ms: number): string {
  const abs = Math.max(0, Math.abs(ms));
  if (abs < 999.5) return `${(abs / 1000).toFixed(2).replace('.', ',')} s`;
  if (abs < 9999.5) return `${(abs / 1000).toFixed(1).replace('.', ',')} s`;
  return `${Math.round(abs / 1000)} s`;
}

/** Volta no formato '1:26,4'. */
export function formatLapClock(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = (safe % 60000) / 1000;
  const secsStr = secs.toFixed(1).padStart(4, '0');
  return `${mins}:${secsStr.replace('.', ',')}`;
}

/** Tempo total no formato '1:42,318'. */
export function formatTotalClock(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = Math.floor(safe % 1000);
  return `${mins}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

/* -------------------------------------------------------------------------- */
/*                          Textos dinâmicos de chegada                       */
/* -------------------------------------------------------------------------- */

type VictoryTier = 'photo' | 'champion' | 'master' | 'unknown';

function getVictoryTier(marginMs: number | null): VictoryTier {
  if (marginMs === null) return 'unknown';
  if (marginMs < 1000) return 'photo';
  if (marginMs <= 4000) return 'champion';
  return 'master';
}

function victoryPhrase(marginMs: number | null): string {
  const tier = getVictoryTier(marginMs);
  if (tier === 'photo') return 'DOMINÂNCIA NO FIO DO BIGODE — decisão no detalhe!';
  if (tier === 'champion') return 'DIA DE CAMPEÃO — vitória sofrida!';
  if (tier === 'master') return 'AULA DE PILOTAGEM — domínio total!';
  return 'DIA DE CAMPEÃO — vitória suada na pista!';
}

function defeatPhrase(gapMs: number, position: number): string {
  if (position === 2) {
    if (gapMs < 1000) return 'POR UM PESTANEJO! A vitória estava na sua mão.';
    if (gapMs < 3000) return 'QUASE LÁ! Você brigou de igual para igual.';
    return 'VICE-CAMPEÃO! O ritmo estava perto — falta um detalhe.';
  }
  if (position === 3) {
    if (gapMs < 3000) return 'NO PÓDIO! Só um detalhe separou você do topo.';
    return 'PÓDIO GARANTIDO! O próximo passo é o lugar mais alto.';
  }
  if (gapMs < 3000) {
    return 'BRIGA ACIRRADA! Faltou pouco para subir no pódio.';
  }
  return 'DIA DIFÍCIL NA PISTA — ajuste o ritmo e cobre a revanche!';
}

/* -------------------------------------------------------------------------- */
/*                              SVG decorativos                               */
/* -------------------------------------------------------------------------- */

function CrownSvg({ className, variant }: { className?: string; variant: 'gold' | 'silver' }) {
  const id = variant === 'gold' ? 'finishCrownGold' : 'finishCrownSilver';
  return (
    <svg className={className} viewBox="0 0 128 92" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="64" y1="6" x2="64" y2="82" gradientUnits="userSpaceOnUse">
          {variant === 'gold' ? (
            <>
              <stop offset="0" stopColor="#fffbe6" />
              <stop offset="0.35" stopColor="#fde047" />
              <stop offset="0.72" stopColor="#f59e0b" />
              <stop offset="1" stopColor="#b45309" />
            </>
          ) : (
            <>
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.5" stopColor="#e2e8f0" />
              <stop offset="1" stopColor="#64748b" />
            </>
          )}
        </linearGradient>
      </defs>
      <path
        d="M14 68 L7 24 L38 45 L64 8 L90 45 L121 24 L114 68 Z"
        fill={`url(#${id})`}
        stroke="#fff7d6"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <rect
        x="14"
        y="66"
        width="100"
        height="14"
        rx="4"
        fill={variant === 'gold' ? '#b45309' : '#475569'}
        stroke="#fff7d6"
        strokeWidth="1.5"
      />
      <circle cx="7" cy="22" r="6" fill="#fffbe6" stroke="#fff7d6" strokeWidth="1.5" />
      <circle cx="64" cy="7" r="6.5" fill="#fffbe6" stroke="#fff7d6" strokeWidth="1.5" />
      <circle cx="121" cy="22" r="6" fill="#fffbe6" stroke="#fff7d6" strokeWidth="1.5" />
      <circle cx="64" cy="52" r="5" fill="#ef4444" />
      <circle cx="43" cy="59" r="4" fill="#38bdf8" />
      <circle cx="85" cy="59" r="4" fill="#38bdf8" />
    </svg>
  );
}

interface LeafSpec {
  cx: number;
  cy: number;
  rot: number;
  rx: number;
  ry: number;
}

/** Folhas do louro distribuídas ao longo de uma curva de Bézier (calculado uma vez). */
const LAUREL_LEAVES: LeafSpec[] = (() => {
  const P0 = [22, 162];
  const P1 = [58, 144];
  const P2 = [62, 74];
  const P3 = [28, 14];
  const out: LeafSpec[] = [];
  const steps = 11;
  for (let i = 0; i < steps; i++) {
    const t = 0.05 + (i / (steps - 1)) * 0.9;
    const u = 1 - t;
    const x = u * u * u * P0[0] + 3 * u * u * t * P1[0] + 3 * u * t * t * P2[0] + t * t * t * P3[0];
    const y = u * u * u * P0[1] + 3 * u * u * t * P1[1] + 3 * u * t * t * P2[1] + t * t * t * P3[1];
    const dx = 3 * u * u * (P1[0] - P0[0]) + 6 * u * t * (P2[0] - P1[0]) + 3 * t * t * (P3[0] - P2[0]);
    const dy = 3 * u * u * (P1[1] - P0[1]) + 6 * u * t * (P2[1] - P1[1]) + 3 * t * t * (P3[1] - P2[1]);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const tangentDeg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    const scale = 0.72 + Math.sin(t * Math.PI) * 0.42;
    for (const side of [-1, 1]) {
      out.push({
        cx: x + nx * 6.4 * side,
        cy: y + ny * 6.4 * side,
        rot: tangentDeg + side * 36,
        rx: 3.3 * scale,
        ry: 8.6 * scale,
      });
    }
  }
  return out;
})();

function LaurelSvg({ className, side }: { className?: string; side: 'left' | 'right' }) {
  return (
    <span className={`${className ?? ''} inline-block shrink-0`} aria-hidden="true">
      <svg
        viewBox="0 0 84 176"
        fill="currentColor"
        style={{ display: 'block', width: '100%', height: 'auto', transform: side === 'left' ? 'scaleX(-1)' : undefined }}
      >
        <path d="M22 162 C56 144 62 76 28 14" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
        {LAUREL_LEAVES.map((leaf, i) => (
          <ellipse
            key={i}
            cx={leaf.cx}
            cy={leaf.cy}
            rx={leaf.rx}
            ry={leaf.ry}
            transform={`rotate(${leaf.rot.toFixed(1)} ${leaf.cx.toFixed(1)} ${leaf.cy.toFixed(1)})`}
          />
        ))}
      </svg>
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*                                  Banner                                    */
/* -------------------------------------------------------------------------- */

export interface RaceFinishBannerProps {
  isVictory: boolean;
  position: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  standings?: RaceStandingEntry[];
  finishSummary?: RaceFinishSummary | null;
  onRestart: () => void;
  compact?: boolean;
  vehicleName?: string;
}

const MEDAL_EMOJI = ['🥇', '🥈', '🥉'];

export const RaceFinishBanner = React.memo(function RaceFinishBanner({
  isVictory,
  position,
  totalRaceMs,
  bestLapMs,
  standings = [],
  finishSummary = null,
  onRestart,
  compact = false,
  vehicleName,
}: RaceFinishBannerProps) {
  const sorted = React.useMemo(
    () => [...standings].sort((a, b) => a.position - b.position),
    [standings],
  );
  const totalRacers = Math.max(sorted.length, finishSummary?.totalRacers ?? 0, 1);
  const totalLaps = finishSummary?.totalLaps ?? 3;
  const podiumEntries = sorted.slice(0, 3);
  const tailEntries = sorted.slice(3);

  const p1 = sorted.find((e) => e.position === 1);
  const p2 = sorted.find((e) => e.position === 2);

  const marginMs = isVictory
    ? finishSummary?.victoryMarginMs ?? (p2 && p2.gapMs !== undefined ? -p2.gapMs : null)
    : null;
  const loseGapMs = !isVictory
    ? finishSummary?.gapToWinnerMs ?? (p1 && p1.gapMs !== undefined ? -p1.gapMs : 0)
    : 0;
  const startPos = finishSummary?.startPosition ?? 0;
  const ledFinalLap = finishSummary?.ledFinalLap ?? false;
  const fastestLapOfRace =
    finishSummary?.fastestLapOfRace ??
    (bestLapMs !== null &&
      !sorted.some((e) => !e.isPlayer && e.bestLapMs !== undefined && e.bestLapMs < bestLapMs));
  const carsFinished = finishSummary?.carsFinished ?? sorted.filter((e) => e.finished).length;
  const winnerName = finishSummary?.winnerName || p1?.name || 'o vencedor';
  const victoryTier = getVictoryTier(marginMs);

  // ---- Hero ----
  const heroText = isVictory
    ? 'VITÓRIA!'
    : position === 2
      ? `FALTOU ${formatGapShort(loseGapMs)}`
      : position === 3
        ? loseGapMs < 4000
          ? `FALTOU ${formatGapShort(loseGapMs)}`
          : 'QUASE NO PÓDIO'
        : 'FIM DE CORRIDA';

  const badgeText = isVictory
    ? 'P1 · CAMPEÃO'
    : position === 2
      ? 'P2 · VICE'
      : position === 3
        ? 'P3 · PÓDIO'
        : `P${position} · CORRIDA`;

  const phrase = isVictory
    ? victoryPhrase(marginMs)
    : defeatPhrase(loseGapMs, position);

  const medalEmoji = isVictory
    ? MEDAL_EMOJI[0]
    : position <= 3
      ? MEDAL_EMOJI[position - 1]
      : '🏁';

  // ---- Conquistas / números ----
  const achievementItems: Array<{ key: string; text: string }> = [];
  if (isVictory) {
    achievementItems.push(
      marginMs !== null
        ? { key: 'Venceu por', text: formatGapShort(marginMs) }
        : { key: 'Vitória', text: 'na corrida de casa' },
    );
    if (bestLapMs !== null) {
      achievementItems.push({
        key: 'Melhor volta',
        text: `${formatLapClock(bestLapMs)}${fastestLapOfRace ? ' · a mais rápida da corrida' : ''}`,
      });
    }
    if (startPos > 1) {
      achievementItems.push({ key: `Largou em ${startPos}º`, text: 'e venceu' });
    } else if (startPos === 1) {
      achievementItems.push({ key: 'Largou na pole', text: 'e venceu' });
    }
    if (ledFinalLap) {
      achievementItems.push({ key: 'Liderou', text: 'a volta final' });
    }
    if (victoryTier === 'photo') {
      achievementItems.push({ key: 'Decisão no detalhe', text: 'menos de 1 segundo de margem' });
    } else if (victoryTier === 'master') {
      achievementItems.push({
        key: 'Domínio total',
        text: `${Math.max(1, totalRacers - 1)} rivais superados em ${totalLaps} voltas`,
      });
    }
    if (carsFinished > 1) {
      achievementItems.push({
        key: 'Bandeirada',
        text: `${carsFinished} carros cruzaram a linha`,
      });
    } else {
      achievementItems.push({
        key: 'Bandeirada',
        text: `primeiro a cruzar a linha entre ${totalRacers} carros`,
      });
    }
  } else {
    achievementItems.push({
      key: 'Ficou a',
      text: `${formatGapShort(loseGapMs)} de ${winnerName}`,
    });
    if (bestLapMs !== null) {
      achievementItems.push({
        key: 'Melhor volta',
        text: `${formatLapClock(bestLapMs)}${fastestLapOfRace ? ' · a mais rápida da corrida' : ''}`,
      });
    }
    if (startPos > 0 && startPos !== position) {
      achievementItems.push({ key: `Largou em ${startPos}º`, text: `e terminou em ${position}º` });
    } else if (startPos > 0) {
      achievementItems.push({ key: `Largou em ${startPos}º`, text: 'e manteve a posição' });
    }
    if (ledFinalLap) {
      achievementItems.push({ key: 'Liderou', text: 'parte da volta final' });
    }
    achievementItems.push({
      key: 'Bandeirada',
      text:
        carsFinished > position
          ? `${carsFinished} carros cruzaram a linha`
          : `${totalRacers - position} carros atrás de você`,
    });
  }

  const gapClass = (entry: RaceStandingEntry): string => {
    if (entry.isPlayer) return 'is-you';
    if (entry.gapMs === undefined) return 'is-muted';
    return entry.gapMs < 0 ? 'is-ahead' : 'is-behind';
  };
  const gapText = (entry: RaceStandingEntry): string => {
    if (entry.isPlayer) return 'VOCÊ';
    if (entry.gapMs === undefined) return '—';
    return formatFinishGap(entry.gapMs);
  };

  return (
    <div
      className={`finish-screen ${isVictory ? 'is-victory' : 'is-defeat'} ${
        compact ? 'is-compact' : ''
      } fixed inset-0 z-30 overflow-hidden select-none`}
      role="dialog"
      aria-modal="true"
      aria-label={
        isVictory
          ? 'Tela de chegada — vitória'
          : `Tela de chegada — ${position}º lugar`
      }
    >
      <div className="finish-backdrop absolute inset-0" aria-hidden="true" />
      {isVictory && <div className="finish-rays" aria-hidden="true" />}
      <div className="finish-vignette" aria-hidden="true" />

      <div
        className={`finish-scroll relative z-10 flex h-full w-full justify-center overflow-y-auto ${
          compact ? 'px-3 py-2' : 'px-4 py-3 sm:px-8 sm:py-5'
        }`}
      >
        <div
          className={`my-auto flex w-full flex-col items-center ${
            compact ? 'max-w-[760px] gap-1' : 'max-w-[1060px] gap-2 sm:gap-2.5'
          }`}
        >
          {/* ---------- Stage 1: coroa + kicker ---------- */}
          <div className="finish-stage stage-1 flex flex-col items-center">
            <CrownSvg className="finish-crown" variant={isVictory ? 'gold' : 'silver'} />
            <div className={`${compact ? 'mt-0.5' : 'mt-1'} flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5`}>
              <span className="finish-kicker">
                {isVictory ? 'SUA COROAÇÃO' : 'CHEGADA'}
                <span className="finish-kicker-dot" />
                {`${totalLaps} VOLTAS`}
                <span className="finish-kicker-dot" />
                {`${totalRacers} CARROS`}
              </span>
              {totalRacers >= 4 && (
                <span className="finish-medal" aria-hidden="true">
                  {medalEmoji}
                </span>
              )}
            </div>
          </div>

          {/* ---------- Stage 2: hero ---------- */}
          <div className="finish-hero-wrap">
            <LaurelSvg className="finish-laurel" side="left" />
            <h1 className="finish-hero">
              <span className="finish-hero-glow" aria-hidden="true" />
              {heroText}
            </h1>
            <LaurelSvg className="finish-laurel" side="right" />
          </div>

          {/* ---------- Stage 3: badge + frase ---------- */}
          <div className="finish-stage stage-3 flex flex-col items-center gap-1.5">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="finish-pos-badge">
                {isVictory ? (
                  <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {badgeText}
              </span>
              {startPos > 0 && startPos !== position && (
                <span
                  className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-200"
                  style={{ fontSize: 'clamp(8px, 1.15vh, 10px)' }}
                >
                  Largou {startPos}º → terminou {position}º
                </span>
              )}
            </div>
            <p className="finish-phrase">{phrase}</p>
          </div>

          {/* ---------- Stage 4: dados (pódio + tempos + conquista) ---------- */}
          <div
            className={`finish-stage stage-4 grid w-full ${
              compact
                ? 'grid-cols-1 gap-1.5'
                : 'grid-cols-1 gap-2 sm:grid-cols-[1.12fr_0.88fr] sm:gap-2.5'
            }`}
          >
            {/* Pódio + restante */}
            <div className={`finish-card flex flex-col ${compact ? 'gap-1 p-1.5' : 'gap-1.5 p-2 sm:p-2.5'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="finish-card-title">
                  {isVictory ? 'Pódio · classificação' : 'Classificação final'}
                </span>
                <span className="finish-card-sub finish-label hidden sm:inline">{`${totalLaps} voltas · ${totalRacers} carros`}</span>
              </div>

              {podiumEntries.length > 0 ? (
                <div className="finish-podium">
                  {podiumEntries.map((entry) => {
                    const pos = entry.position;
                    const medal = pos >= 1 && pos <= 3 ? MEDAL_EMOJI[pos - 1] : '🏁';
                    return (
                      <div
                        key={`${pos}-${entry.name}`}
                        className={`finish-podium-card ${pos <= 3 ? `is-p${pos}` : ''} ${
                          entry.isPlayer ? 'is-player' : ''
                        }`}
                      >
                        <span
                          className="finish-podium-stripe"
                          style={{ backgroundColor: entry.colorHex }}
                          aria-hidden="true"
                        />
                        <div className="finish-podium-top">
                          <span
                            className={`finish-podium-pos ${
                              pos === 1 ? 'is-gold' : pos === 2 ? 'is-silver' : 'is-bronze'
                            }`}
                          >
                            <span aria-hidden="true">{medal}</span> {pos}º
                          </span>
                          {entry.finished && !entry.isPlayer && (
                            <Check className="h-3 w-3 shrink-0 text-amber-300/80" aria-hidden="true" />
                          )}
                        </div>
                        <div className="finish-podium-name">
                          <span
                            className="inline-block h-2 w-2 shrink-0 rounded-full shadow-[0_0_6px_rgba(255,255,255,0.35)]"
                            style={{ backgroundColor: entry.colorHex }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{entry.name}</span>
                        </div>
                        <div className={`finish-podium-gap ${gapClass(entry)}`}>{gapText(entry)}</div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="finish-label py-2 text-center">Classificação indisponível</div>
              )}

              {tailEntries.length > 0 && (
                <div className="flex flex-1 flex-col justify-center">
                  {tailEntries.map((entry) => (
                    <div
                      key={`${entry.position}-${entry.name}`}
                      className={`finish-tail-row ${entry.isPlayer ? 'is-player' : ''}`}
                    >
                      <span className="finish-tail-pos">{entry.position}º</span>
                      <span
                        className="inline-block h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: entry.colorHex }}
                        aria-hidden="true"
                      />
                      <span className="finish-tail-name">{entry.name}</span>
                      {entry.finished && (
                        <Flag className="h-2.5 w-2.5 shrink-0 text-zinc-500" aria-hidden="true" />
                      )}
                      <span className="finish-tail-gap" style={{ color: entry.isPlayer ? '#fde047' : undefined }}>
                        {gapText(entry)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Tempos + conquista */}
            <div className="flex flex-col gap-1.5">
              <div className={`finish-card grid grid-cols-3 gap-1 ${compact ? 'p-1.5' : 'p-2'}`}>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="finish-label flex items-center gap-1">
                    <Trophy className="h-2.5 w-2.5 shrink-0" aria-hidden="true" /> Posição
                  </span>
                  <span className="finish-value">
                    {position}º<span className="text-zinc-400 text-[0.7em]">/{totalRacers}</span>
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="finish-label flex items-center gap-1">
                    <Timer className="h-2.5 w-2.5 shrink-0" aria-hidden="true" /> Tempo total
                  </span>
                  <span className="finish-value" style={{ fontSize: 'clamp(11px, 1.85vh, 17px)' }}>
                    {formatTotalClock(totalRaceMs)}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="finish-label flex items-center gap-1">
                    <Clock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" /> Melhor volta
                  </span>
                  <span className="finish-value is-gold" style={{ fontSize: 'clamp(11px, 1.85vh, 17px)' }}>
                    {bestLapMs !== null ? formatLapClock(bestLapMs) : '--:--,-'}
                  </span>
                  {fastestLapOfRace && bestLapMs !== null && (
                    <span className="inline-flex w-fit items-center gap-1 rounded-full bg-amber-400/15 px-1.5 py-[1px] text-[8px] font-bold uppercase tracking-[0.12em] text-amber-300">
                      <Star className="h-2 w-2" aria-hidden="true" /> Mais rápida
                    </span>
                  )}
                </div>
              </div>

              <div className={`finish-achievement flex-1 ${compact ? 'p-1.5' : 'p-2 sm:p-2.5'}`}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Medal className="h-4 w-4 text-amber-300" aria-hidden="true" />
                    <span className="finish-card-title">
                      {isVictory ? 'Conquista' : 'Seus números'}
                    </span>
                  </div>
                  <span className="finish-achievement-chip">
                    {isVictory ? 'Desbloqueada' : 'Quase lá'}
                  </span>
                </div>
                <ul className={`flex flex-col ${compact ? 'gap-[3px]' : 'gap-1 sm:gap-1.5'}`}>
                  {achievementItems.map((item, i) => (
                    <li
                      key={`${item.key}-${i}`}
                      className="finish-achievement-item"
                      style={{ animationDelay: `${1.05 + i * 0.13}s` }}
                    >
                      <span className="finish-check" aria-hidden="true">
                        <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
                      </span>
                      <span>
                        <span className="finish-achv-key">{item.key}</span> {item.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* ---------- Stage 5: CTA ---------- */}
          <div className="finish-stage stage-5 flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onRestart}
              className={`finish-cta ${isVictory ? '' : 'is-defeat'}`}
              aria-label={isVictory ? 'Correr novamente' : 'Revanche — correr novamente'}
            >
              {isVictory ? (
                <RotateCcw className={compact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
              ) : (
                <Swords className={compact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
              )}
              <span>{isVictory ? 'Correr novamente' : 'Revanche'}</span>
            </button>
            {vehicleName && !compact && (
              <span className="finish-cta-hint">{vehicleName}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export default RaceFinishBanner;
