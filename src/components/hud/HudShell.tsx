import React, { useEffect, useState } from 'react';
import { Pause } from 'lucide-react';
import { GameButton } from '../ui';
import '../ui/ui.css';
import './hud.css';

/* -------------------------------------------------------------------------- */
/*                     Topo-esquerda: status da corrida                       */
/* -------------------------------------------------------------------------- */

function fmtTime(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export interface RaceStatusCardProps {
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  lapTimeMs: number;
  bestLapMs: number | null;
  /** Legado: ignorado (o chip de dificuldade saiu do HUD). */
  difficultyLabel?: string;
  compact?: boolean;
}

export const RaceStatusCard = React.memo(function RaceStatusCard({
  position,
  totalRacers,
  lap,
  totalLaps,
  lapTimeMs,
  bestLapMs,
  compact = false,
}: RaceStatusCardProps) {
  return (
    <div
      className={`cr-status${compact ? ' is-compact' : ''}`}
      role="group"
      aria-label={`Posição ${position} de ${totalRacers}, volta ${lap} de ${totalLaps}, tempo da volta ${fmtTime(lapTimeMs)}`}
    >
      <div className="cr-status-pos" data-testid="hud-position">
        <span className="cr-status-label">POS</span>
        <span className="cr-status-pos-line">
          <span className="cr-status-pos-num">{position}</span>
          <span className="cr-status-pos-suffix">º</span>
          <span className="cr-status-pos-total">/{totalRacers}</span>
        </span>
      </div>

      <div className="cr-status-meta">
        <div className="cr-status-row" data-testid="hud-lap">
          <span className="cr-status-label">VOLTA</span>
          <span className="cr-status-value">
            {lap}/{totalLaps}
          </span>
        </div>
        <div className="cr-status-row" data-testid="hud-lap-time">
          <span className="cr-status-label">TEMPO</span>
          <span className="cr-status-value">{fmtTime(lapTimeMs)}</span>
        </div>
        {!compact && bestLapMs !== null && (
          <div className="cr-status-row is-best" data-testid="hud-best-lap">
            <span className="cr-status-label">MELHOR</span>
            <span className="cr-status-value">{fmtTime(bestLapMs)}</span>
          </div>
        )}
      </div>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     Topo-direita: PAUSA [Esc] + FPS opcional               */
/* -------------------------------------------------------------------------- */

export interface HudTopBarProps {
  compactHud?: boolean;
  showFps?: boolean;
  fps?: number;
  onOpenPause: () => void;
  /* ---- Props legadas aceitas e ignoradas (compatibilidade com App antigo) ---- */
  currentTime?: number;
  formatTimeOfDay?: (hour: number) => { timeStr: string; isNight: boolean };
  onSetTime?: (hour: number) => void;
  onAdjustTime?: (delta: number) => void;
  graphicsQuality?: string;
  resolvedGraphicsQuality?: string | null;
  onChangeGraphicsQuality?: (quality: never) => void;
  selectedCarId?: string;
  switchingCar?: boolean;
  carHudVisible?: boolean;
  onCycleCar?: () => void;
  onCycleCamera?: () => void;
  audioOn?: boolean;
  volume?: number;
  volumeHudVisible?: boolean;
  onToggleAudio?: () => void;
  muteBtnRef?: React.RefObject<HTMLButtonElement | null>;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const HudTopBar = React.memo(function HudTopBar({
  showFps = false,
  fps = 0,
  onOpenPause,
}: HudTopBarProps) {
  return (
    <div className="cr-hud-topbar">
      {showFps && (
        <div
          className={`cr-hud-fps ${fps >= 50 ? 'is-good' : fps >= 30 ? 'is-mid' : 'is-bad'}`}
          aria-label={`${fps} quadros por segundo`}
          data-testid="hud-fps"
        >
          <span className="cr-hud-fps-num">{fps}</span>
          <span className="cr-hud-fps-unit">FPS</span>
        </div>
      )}
      <GameButton
        type="button"
        variant="default"
        size="sm"
        className="cr-hud-pause"
        icon={<Pause size={14} strokeWidth={2.6} aria-hidden="true" />}
        kbd="Esc"
        onClick={onOpenPause}
        aria-label="Abrir pausa (Esc)"
        title="Pausa (Esc)"
        data-testid="hud-pause-btn"
      >
        Pausa
      </GameButton>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     Dica contextual de atalhos (~8 s)                      */
/* -------------------------------------------------------------------------- */

const HINT_ITEMS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'C', label: 'Câmera' },
  { key: 'U', label: 'Recuperar' },
  { key: 'X', label: 'Desvirar' },
  { key: 'Esc', label: 'Pausa' },
];

export function ShortcutHint({ compact = false }: { compact?: boolean }): React.ReactElement | null {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 8000);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible || compact) return null;

  return (
    <div className="cr-hint" role="note" aria-label="Atalhos de corrida">
      {HINT_ITEMS.map((item, idx) => (
        <React.Fragment key={item.key}>
          {idx > 0 && <span className="cr-hint-sep" aria-hidden="true" />}
          <span className="cr-hint-item">
            <kbd className="cr-hud-kbd">{item.key}</kbd> {item.label}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}
