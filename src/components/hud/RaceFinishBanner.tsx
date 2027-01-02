import React from 'react';
import { Check, Flag, RotateCcw, Star, Swords } from 'lucide-react';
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
  if (tier === 'photo') return 'Decisão no detalhe — você segurou a ponta até a linha.';
  if (tier === 'champion') return 'Vitória consistente do início à bandeirada.';
  if (tier === 'master') return 'Ritmo dominante durante toda a corrida.';
  return 'Vitória confirmada na bandeirada.';
}

function defeatPhrase(gapMs: number, position: number): string {
  if (position === 2) {
    if (gapMs < 5) return 'Chegada lado a lado — decisão no detalhe.';
    if (gapMs < 1000) return 'Por um instante — a vitória esteve na sua mão.';
    if (gapMs < 3000) return 'Vice-campeão, disputando de igual para igual.';
    return 'Segundo lugar sólido — ajuste o ritmo para o topo.';
  }
  if (position === 3) {
    if (gapMs < 5) return 'Pódio garantido em chegada apertadíssima.';
    if (gapMs < 3000) return 'No pódio — apenas um detalhe separou você do topo.';
    return 'Pódio garantido. O próximo passo é liderar.';
  }
  if (gapMs < 3000) {
    return 'Briga acirrada até o fim — faltou pouco para o pódio.';
  }
  return 'Corrida encerrada. Volte para a pista e busque a revanche.';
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
  /** Rótulo opcional da ação principal (ex.: "Próxima rodada" no campeonato). */
  primaryLabel?: string;
}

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
  primaryLabel,
}: RaceFinishBannerProps) {
  const sorted = React.useMemo(
    () => [...standings].sort((a, b) => a.position - b.position),
    [standings],
  );
  const totalRacers = Math.max(sorted.length, finishSummary?.totalRacers ?? 0, 1);
  const totalLaps = finishSummary?.totalLaps ?? 3;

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
  const isPhotoDefeat = !isVictory && loseGapMs > 0 && loseGapMs < 5;
  const hasRealLoseGap = !isVictory && loseGapMs >= 5;

  const heroText = isVictory
    ? 'Vitória'
    : position === 2
      ? hasRealLoseGap
        ? `Faltou ${formatGapShort(loseGapMs)}`
        : 'Vice-campeão'
      : position === 3
        ? hasRealLoseGap && loseGapMs < 4000
          ? `Faltou ${formatGapShort(loseGapMs)}`
          : 'Pódio garantido'
        : 'Fim de corrida';

  const posLabel = isVictory
    ? 'P1 · Campeão'
    : position === 2
      ? 'P2 · Vice'
      : position === 3
        ? 'P3 · Pódio'
        : `P${position} · Chegada`;

  const phrase = isVictory
    ? victoryPhrase(marginMs)
    : defeatPhrase(loseGapMs, position);

  // ---- Resumo conciso ----
  const highlights: Array<{ key: string; text: string }> = [];
  if (isVictory) {
    highlights.push(
      marginMs !== null && marginMs >= 5
        ? { key: 'Venceu por', text: formatGapShort(marginMs) }
        : { key: 'Vitória', text: 'na bandeirada final' },
    );
    if (bestLapMs !== null) {
      highlights.push({
        key: 'Melhor volta',
        text: `${formatLapClock(bestLapMs)}${fastestLapOfRace ? ' (mais rápida)' : ''}`,
      });
    }
    if (startPos > 1) {
      highlights.push({ key: 'Largada', text: `${startPos}º → 1º` });
    } else if (startPos === 1) {
      highlights.push({ key: 'Largada', text: 'pole e vitória' });
    }
    if (ledFinalLap && victoryTier !== 'master') {
      highlights.push({ key: 'Ritmo', text: 'liderou a volta final' });
    } else if (victoryTier === 'master') {
      highlights.push({
        key: 'Margem',
        text: `${Math.max(1, totalRacers - 1)} rivais superados`,
      });
    }
    highlights.push({
      key: 'Grid',
      text:
        carsFinished > 1
          ? `${carsFinished} de ${totalRacers} finalizaram`
          : `1º entre ${totalRacers} carros`,
    });
  } else {
    highlights.push(
      hasRealLoseGap
        ? { key: 'Diferença', text: `${formatGapShort(loseGapMs)} atrás de ${winnerName}` }
        : isPhotoDefeat
          ? { key: 'Chegada', text: `no detalhe contra ${winnerName}` }
          : { key: 'Vencedor', text: winnerName },
    );
    if (bestLapMs !== null) {
      highlights.push({
        key: 'Melhor volta',
        text: `${formatLapClock(bestLapMs)}${fastestLapOfRace ? ' (mais rápida)' : ''}`,
      });
    }
    if (startPos > 0 && startPos !== position) {
      highlights.push({ key: 'Largada', text: `${startPos}º → ${position}º` });
    } else if (startPos > 0) {
      highlights.push({ key: 'Largada', text: `${startPos}º · manteve posição` });
    }
    if (ledFinalLap) {
      highlights.push({ key: 'Volta final', text: 'liderou parte do trecho' });
    }
    highlights.push({
      key: 'Bandeirada',
      text:
        carsFinished > position
          ? `${carsFinished} carros finalizaram`
          : `${Math.max(0, totalRacers - position)} carros atrás de você`,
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
      } fixed inset-0 z-30 pointer-events-none overflow-hidden select-none`}
      role="dialog"
      aria-modal="true"
      aria-label={
        isVictory
          ? 'Tela de chegada — vitória'
          : `Tela de chegada — ${position}º lugar`
      }
    >
      {/* Scrim direcional bem leve: centro totalmente aberto para ver a I.A. dirigindo */}
      <div className="finish-scrim-top" aria-hidden="true" />
      <div className="finish-scrim-bottom" aria-hidden="true" />

      <div className="finish-layout">
        {/* ---- Faixa superior flutuante (sem caixa, sem ícones excessivos) ---- */}
        <header className="finish-header finish-anim-header">
          <div className="finish-kicker-row">
            <span className="finish-kicker-accent">{posLabel}</span>
            <span className="finish-sep" aria-hidden="true">/</span>
            <span>{`${totalLaps} voltas`}</span>
            <span className="finish-sep" aria-hidden="true">/</span>
            <span>{`${totalRacers} carros`}</span>
            {startPos > 0 && startPos !== position && (
              <>
                <span className="finish-sep" aria-hidden="true">/</span>
                <span>{`Largou ${startPos}º`}</span>
              </>
            )}
          </div>

          <h1 className="finish-title">{heroText}</h1>
          <p className="finish-subtitle">{phrase}</p>
        </header>

        {/* Espaço central livre para assistir a corrida ao vivo */}
        <div className="finish-viewport-window" aria-hidden="true" />

        {/* ---- Dock inferior translúcido estilo transmissão ---- */}
        <section
          className="finish-dock finish-anim-dock pointer-events-auto"
          aria-label="Resumo e classificação final"
        >
          {/* Coluna 1: Classificação */}
          <div className="finish-col finish-col-standings">
            <div className="finish-col-head">
              <span className="finish-section-label">
                {isVictory ? 'Classificação · pódio' : 'Classificação final'}
              </span>
              <span className="finish-section-meta">{`${carsFinished}/${totalRacers} ok`}</span>
            </div>

            {sorted.length > 0 ? (
              <ul className="finish-standings-list">
                {sorted.map((entry) => {
                  const pos = entry.position;
                  const rankClass =
                    pos === 1 ? 'is-p1' : pos === 2 ? 'is-p2' : pos === 3 ? 'is-p3' : '';
                  return (
                    <li
                      key={`${pos}-${entry.name}`}
                      className={`finish-standing-row ${entry.isPlayer ? 'is-player' : ''}`}
                    >
                      <span className={`finish-standing-pos ${rankClass}`}>{pos}º</span>
                      <span
                        className="finish-swatch"
                        style={{ backgroundColor: entry.colorHex }}
                        aria-hidden="true"
                      />
                      <span className="finish-standing-name">{entry.name}</span>
                      {entry.finished && !entry.isPlayer && (
                        <Flag className="finish-flag-icon" aria-hidden="true" />
                      )}
                      <span className={`finish-standing-gap ${gapClass(entry)}`}>
                        {gapText(entry)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="finish-empty">Classificação indisponível</div>
            )}
          </div>

          {/* Coluna 2: Tempos + Resumo */}
          <div className="finish-col finish-col-stats">
            <div className="finish-metrics-grid">
              <div className="finish-metric">
                <span className="finish-metric-label">Posição</span>
                <span className="finish-metric-value">
                  {position}º<span className="finish-metric-dim">/{totalRacers}</span>
                </span>
              </div>
              <div className="finish-metric">
                <span className="finish-metric-label">Tempo total</span>
                <span className="finish-metric-value">{formatTotalClock(totalRaceMs)}</span>
              </div>
              <div className="finish-metric">
                <span className="finish-metric-label">Melhor volta</span>
                <div className="finish-metric-inline">
                  <span className="finish-metric-value is-accent">
                    {bestLapMs !== null ? formatLapClock(bestLapMs) : '--:--,-'}
                  </span>
                  {fastestLapOfRace && bestLapMs !== null && (
                    <span className="finish-fastest-tag">
                      <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                      Rápida
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="finish-highlights">
              {highlights.slice(0, compact ? 3 : 4).map((item, idx) => (
                <div key={`${item.key}-${idx}`} className="finish-highlight-item">
                  <Check className="finish-highlight-check" strokeWidth={2.5} aria-hidden="true" />
                  <span className="finish-highlight-text">
                    <strong>{item.key}</strong> {item.text}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Coluna 3: Ação */}
          <div className="finish-col finish-col-action">
            <button
              type="button"
              onClick={onRestart}
              className="finish-cta"
              aria-label={primaryLabel ?? (isVictory ? 'Correr novamente' : 'Revanche — correr novamente')}
              data-testid="finish-banner-cta"
            >
              {isVictory ? (
                <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Swords className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{primaryLabel ?? (isVictory ? 'Correr novamente' : 'Revanche')}</span>
            </button>
            {vehicleName && <span className="finish-vehicle-name">{vehicleName}</span>}
          </div>
        </section>
      </div>
    </div>
  );
});

export default RaceFinishBanner;
