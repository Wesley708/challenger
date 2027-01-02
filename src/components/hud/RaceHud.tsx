import React from 'react';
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

export const RaceStartBanner = React.memo(function RaceStartBanner({
  racePhase,
  totalRaceMs,
  onStartRace,
  compact = false,
}: RaceStartBannerProps) {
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

  // COUNTDOWN: pill mínimo no rodapé (os pods do pórtico contam na tela).
  if (racePhase === 'countdown') {
    return (
      <div className="cr-start-wrap">
        <div data-testid="countdown-pill" className="cr-countdown-pill">
          <span className="cr-countdown-dot" aria-hidden="true" />
          <span>PREPARE-SE</span>
        </div>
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
