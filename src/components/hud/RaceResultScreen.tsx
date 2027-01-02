import React, { useEffect, useRef } from 'react';
import { Car, Home, Star } from 'lucide-react';
import type { RaceFinishSummary, RaceStandingEntry } from '../../engine/vehicles/carMechanics';
import type { ChampionshipState } from '../../engine/race/championship';
import { GameButton } from '../ui';
import '../ui/ui.css';
import './hud.css';
import '../menu/pauseResult.css';
import { ChampionshipFinishCard } from './ChampionshipOverlay';

/* -------------------------------------------------------------------------- */
/*                              Formatação pt-BR                              */
/* -------------------------------------------------------------------------- */

/** Deltas sempre com sinal, 3 casas, ponto decimal e unidade explícita: `+0.000 s` / `-2.161 s`. */
function formatFinishGap(ms: number): string {
  const abs = Math.max(0, Math.abs(ms));
  const sign = ms < 0 ? '-' : '+';
  return `${sign}${(abs / 1000).toFixed(3)} s`;
}

/** Melhor volta no formato `m:ss.t` (ex.: `1:26.4`). */
function formatLapClock(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = (safe % 60000) / 1000;
  return `${mins}:${secs.toFixed(1).padStart(4, '0')}`;
}

/** Tempo total no formato `m:ss.mmm` (ex.: `4:05.000`). */
function formatTotalClock(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const millis = Math.floor(safe % 1000);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/* -------------------------------------------------------------------------- */
/*                         Tela de resultado unificada                        */
/* -------------------------------------------------------------------------- */

export type RaceResultPrimaryKind = 'quick-restart' | 'next-round' | 'final';

export interface RaceResultScreenProps {
  mode: 'quick' | 'championship';
  isVictory: boolean;
  position: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  standings: readonly RaceStandingEntry[];
  finishSummary: RaceFinishSummary | null;
  compact: boolean;
  vehicleName: string;
  /** Estado já atualizado com a rodada recém-gravada (inclui status concluído). */
  championship: ChampionshipState | null;
  applyingChampionship: boolean;
  /** Ação primária contextual (revanche / próxima rodada / classificação final). */
  onPrimary: () => void;
  onOpenGarage: () => void;
  onExit: () => void;
}

export function RaceResultScreen({
  mode,
  isVictory,
  position,
  totalRaceMs,
  bestLapMs,
  standings,
  finishSummary,
  compact,
  vehicleName,
  championship,
  applyingChampionship,
  onPrimary,
  onOpenGarage,
  onExit,
}: RaceResultScreenProps) {
  const primaryRef = useRef<HTMLButtonElement | null>(null);
  const hasChamp = mode === 'championship' && championship !== null;
  const champ = hasChamp ? championship : null;

  const sorted = React.useMemo(
    () => [...standings].sort((a, b) => a.position - b.position),
    [standings],
  );
  const totalRacers = Math.max(sorted.length, finishSummary?.totalRacers ?? 0, 1);
  const totalLaps = finishSummary?.totalLaps ?? 3;
  const carsFinished = finishSummary?.carsFinished ?? sorted.filter((e) => e.finished).length;
  const fastestLapOfRace =
    finishSummary?.fastestLapOfRace ??
    (bestLapMs !== null &&
      !sorted.some((e) => !e.isPlayer && e.bestLapMs !== undefined && e.bestLapMs < bestLapMs));

  const primaryKind: RaceResultPrimaryKind = !champ
    ? 'quick-restart'
    : champ.status === 'completed'
      ? 'final'
      : 'next-round';

  // Próxima rodada a disputar (estado já registrado: currentRound aponta para a próxima).
  const nextRoundIndex = (() => {
    if (!champ) return -1;
    const firstOpen = champ.rounds.findIndex((r) => !r.completed);
    if (firstOpen >= 0) return firstOpen;
    return Math.min(champ.currentRound, Math.max(0, champ.rounds.length - 1));
  })();
  const nextRound = nextRoundIndex >= 0 ? champ?.rounds[nextRoundIndex] ?? null : null;

  const isApplying = applyingChampionship && hasChamp;
  const primaryLabel = isApplying
    ? 'PREPARANDO PRÓXIMA RODADA…'
    : primaryKind === 'quick-restart'
      ? 'CORRER NOVAMENTE'
      : primaryKind === 'final'
        ? 'VER CLASSIFICAÇÃO FINAL'
        : 'PRÓXIMA RODADA';
  const primarySub =
    !isApplying && primaryKind === 'next-round' && nextRound
      ? `R${nextRoundIndex + 1} · ${nextRound.circuitName}`
      : null;

  // Foco inicial no primário.
  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true });
  }, []);

  // Teclado: Enter = primário (se o foco não estiver em outro controle), Esc = sair.
  // Handler em captura para não duplicar com o handler global do App.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onExit();
        return;
      }

      if (event.key === 'Enter') {
        const active = document.activeElement;
        const isInteractive =
          active instanceof HTMLElement &&
          (active.tagName === 'BUTTON' ||
            active.tagName === 'A' ||
            active.tagName === 'INPUT' ||
            active.tagName === 'SELECT' ||
            active.tagName === 'TEXTAREA' ||
            active.getAttribute('role') === 'button' ||
            active.isContentEditable);
        if (isInteractive) return;
        event.preventDefault();
        event.stopPropagation();
        if (!isApplying) onPrimary();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [onExit, onPrimary, isApplying]);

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

  const heroTitle = isVictory ? 'VITÓRIA' : `${position}º LUGAR`;

  return (
    <div
      className={`cr-result-screen ${isVictory ? 'is-victory' : 'is-defeat'}${
        compact ? ' is-compact' : ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={`Resultado da corrida — ${isVictory ? 'vitória' : `${position}º lugar`}`}
      data-testid="result-screen"
    >
      <div className="cr-result-scrim-top" aria-hidden="true" />
      <div className="cr-result-scrim-bottom" aria-hidden="true" />

      <div className="cr-result-layout">
        <header className="cr-result-hero">
          <h1 className="cr-result-title">{heroTitle}</h1>
          <span className="cr-result-sub">
            {totalLaps} voltas · {totalRacers} carros · {vehicleName}
          </span>
        </header>

        <div className="cr-result-window" aria-hidden="true" />

        <section className="cr-result-dock" aria-label="Resumo e classificação final">
          <div className={`cr-result-cols${hasChamp ? ' has-champ' : ''}`}>
            {/* Coluna 1: classificação */}
            <div className="cr-result-col cr-result-col-standings">
              <div className="cr-result-col-head">
                <span className="cr-result-col-title">CLASSIFICAÇÃO</span>
                <span className="cr-result-col-meta">
                  {Math.max(carsFinished, 0)} de {totalRacers} concluíram
                </span>
              </div>
              {sorted.length > 0 ? (
                <ol className="cr-result-standings" data-testid="result-standings">
                  {sorted.map((entry) => (
                    <li
                      key={`${entry.position}-${entry.name}`}
                      className={`cr-result-row${entry.isPlayer ? ' is-player' : ''}${
                        entry.position === 1 ? ' is-p1' : ''
                      }`}
                      data-testid="result-standing-row"
                    >
                      <span className="cr-result-pos">{entry.position}º</span>
                      <span
                        className="cr-result-swatch"
                        style={{ backgroundColor: entry.colorHex }}
                        aria-hidden="true"
                      />
                      <span className="cr-result-name">{entry.name}</span>
                      <span className={`cr-result-gap ${gapClass(entry)}`}>{gapText(entry)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <div className="cr-result-empty">Classificação indisponível</div>
              )}
            </div>

            {/* Coluna 2: seus números */}
            <div className="cr-result-col cr-result-col-numbers">
              <div className="cr-result-col-head">
                <span className="cr-result-col-title">SEUS NÚMEROS</span>
              </div>
              <div className="cr-result-metrics">
                <div className="cr-result-metric">
                  <span className="cr-result-metric-label">POSIÇÃO</span>
                  <span className="cr-result-metric-value">
                    {position}º<small>/{totalRacers}</small>
                  </span>
                </div>
                <div className="cr-result-metric">
                  <span className="cr-result-metric-label">TEMPO TOTAL</span>
                  <span className="cr-result-metric-value">{formatTotalClock(totalRaceMs)}</span>
                </div>
                <div className="cr-result-metric">
                  <span className="cr-result-metric-label">MELHOR VOLTA</span>
                  <span className="cr-result-metric-value is-best">
                    {bestLapMs !== null ? formatLapClock(bestLapMs) : '--:--.-'}
                    {fastestLapOfRace && bestLapMs !== null && (
                      <span className="cr-result-fastest">
                        <Star size={9} fill="currentColor" aria-hidden="true" /> RÁPIDA
                      </span>
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Coluna 3: campeonato */}
            {champ && (
              <div className="cr-result-col cr-result-col-champ">
                <ChampionshipFinishCard
                  championship={champ}
                  standings={standings}
                  compact={compact}
                />
              </div>
            )}
          </div>

          <div className="cr-result-actions">
            <GameButton
              ref={primaryRef}
              type="button"
              variant="primary"
              size="lg"
              className="cr-result-primary"
              onClick={onPrimary}
              disabled={isApplying}
              aria-busy={isApplying || undefined}
              data-testid="result-primary"
              data-primary-kind={primaryKind}
            >
              <span className="cr-result-primary-label">{primaryLabel}</span>
              {primarySub && <span className="cr-result-primary-sub">{primarySub}</span>}
            </GameButton>
            <GameButton
              type="button"
              variant="default"
              size="md"
              icon={<Car size={16} aria-hidden="true" />}
              onClick={onOpenGarage}
              disabled={isApplying}
              data-testid="result-garage"
            >
              GARAGEM
            </GameButton>
            <GameButton
              type="button"
              variant="ghost"
              size="md"
              className="cr-result-exit"
              icon={<Home size={16} aria-hidden="true" />}
              onClick={onExit}
              disabled={isApplying}
              data-testid="result-exit"
            >
              SAIR
            </GameButton>
          </div>
        </section>
      </div>
    </div>
  );
}

export default RaceResultScreen;
