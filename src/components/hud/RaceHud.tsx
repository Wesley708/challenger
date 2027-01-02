import React, { useEffect, useRef, useState } from 'react';
import { Flag } from 'lucide-react';
import type { RacePhase } from '../../engine/vehicles/carMechanics';
import './hud.css';

export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

interface RaceHudStripProps {
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  lapTimeMs: number;
  compact?: boolean;
}

/** Faixa legada de status (mantida para compatibilidade de imports; o HUD usa RaceStatusCard). */
export const RaceHudStrip = React.memo(function RaceHudStrip({
  lap,
  totalLaps,
  position,
  totalRacers,
  lapTimeMs,
  compact = false,
}: RaceHudStripProps) {
  return (
    <div className={`cr-status${compact ? ' is-compact' : ''}`} aria-hidden="true">
      <div className="cr-status-pos">
        <span className="cr-status-label">POS</span>
        <span className="cr-status-pos-line">
          <span className="cr-status-pos-num">{position}</span>
          <span className="cr-status-pos-suffix">º</span>
          <span className="cr-status-pos-total">/{totalRacers}</span>
        </span>
      </div>
      <div className="cr-status-meta">
        <div className="cr-status-row">
          <span className="cr-status-label">VOLTA</span>
          <span className="cr-status-value">
            {lap}/{totalLaps}
          </span>
        </div>
        <div className="cr-status-row">
          <span className="cr-status-label">TEMPO</span>
          <span className="cr-status-value">{formatRaceTime(lapTimeMs)}</span>
        </div>
      </div>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     Avisos de largada (ready / countdown / GO)             */
/* -------------------------------------------------------------------------- */

interface RaceStartBannerProps {
  racePhase: RacePhase;
  countdownLights?: number;
  totalRaceMs: number;
  onStartRace: () => void;
  compact?: boolean;
}

type CountdownDigit = 3 | 2 | 1;

/** 3 · 2 · 1 em três janelas iguais (~1,31 s cada) dentro dos 3,93 s de largada. */
function countdownDigitAt(elapsedMs: number): CountdownDigit {
  if (elapsedMs >= 2620) return 1;
  if (elapsedMs >= 1310) return 2;
  return 3;
}

/** Os 5 pods do pórtico acendem a cada 0,82 s (studioScene) — âncora para retomar após pausa. */
function estimateCountdownElapsedMs(lights: number): number {
  const lit = Math.max(1, Math.min(5, lights));
  return Math.min(3000, (lit - 1) * 820);
}

export const RaceStartBanner = React.memo(function RaceStartBanner({
  racePhase,
  countdownLights = 0,
  totalRaceMs,
  onStartRace,
  compact = false,
}: RaceStartBannerProps) {
  const [countdownDigit, setCountdownDigit] = useState<CountdownDigit>(3);
  const countdownLightsRef = useRef(countdownLights);
  countdownLightsRef.current = countdownLights;

  useEffect(() => {
    if (racePhase !== 'countdown') return;
    const startAt = performance.now() - estimateCountdownElapsedMs(countdownLightsRef.current);
    const tick = () => {
      setCountdownDigit(countdownDigitAt(performance.now() - startAt));
    };
    tick();
    const timer = window.setInterval(tick, 80);
    return () => window.clearInterval(timer);
  }, [racePhase]);

  // GO flash curto (~0.95 s) — some sozinho.
  if (racePhase === 'racing' && totalRaceMs >= 950) {
    return null;
  }

  // READY: pill discreto no rodapé; o pórtico 3D é o protagonista.
  if (racePhase === 'ready') {
    return (
      <div className="cr-start-wrap">
        <button
          type="button"
          onClick={onStartRace}
          aria-label="Iniciar largada da corrida (Enter ou clique)"
          data-testid="start-race-pill"
          className="cr-start-pill"
          style={compact ? { height: 40, paddingLeft: 10, paddingRight: 14 } : undefined}
        >
          <span className="cr-start-pill-icon" aria-hidden="true">
            <Flag size={13} />
          </span>
          <span className="cr-start-pill-label">INICIAR LARGADA</span>
          <span className="cr-start-pill-sep" aria-hidden="true" />
          <span className="cr-start-pill-sub">
            <kbd className="cr-hud-kbd">Enter</kbd> ou clique
          </span>
        </button>
      </div>
    );
  }

  // COUNTDOWN: 3 · 2 · 1 grande no palco central, com PREPARE-SE como kicker acima.
  // O testid permanece no contêiner (inclui o texto PREPARE-SE + o dígito atual).
  if (racePhase === 'countdown') {
    return (
      <div
        className="cr-countdown-wrap"
        data-testid="countdown-pill"
        role="status"
        aria-live="assertive"
      >
        <div className="cr-countdown-pill">
          <span className="cr-countdown-dot" aria-hidden="true" />
          <span>PREPARE-SE</span>
        </div>
        <span key={countdownDigit} className="cr-countdown-num">
          {countdownDigit}
        </span>
      </div>
    );
  }

  // GO: flash único no centro.
  return (
    <div className="cr-go-wrap">
      <span data-testid="go-flash" className="cr-go-flash">
        VAI!
      </span>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                 Resultado legado (re-export mantido para compatibilidade)  */
/* -------------------------------------------------------------------------- */

export { RaceFinishBanner, type RaceFinishBannerProps } from './RaceFinishBanner';
