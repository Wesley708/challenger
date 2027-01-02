import React from 'react';
import type { DriveMode, TransmissionMode } from '../../engine/vehicles/carMechanics';
import '../ui/ui.css';
import './hud.css';

function formatGear(gear: number, gearLabel: string): { main: string; suffix: string; reverse: boolean } {
  if (gear < 0 || gearLabel === 'R') return { main: 'R', suffix: '', reverse: true };
  if (gear === 0 || gearLabel === 'N') return { main: 'N', suffix: '', reverse: false };
  const clamped = Math.max(1, Math.min(9, Math.round(gear)));
  return { main: String(clamped), suffix: 'º', reverse: false };
}

export interface ArcTachometerHudProps {
  speedKmh: number;
  gear: number;
  gearLabel: string;
  compact?: boolean;
  /* ---- Props legadas aceitas e ignoradas (sem RPM / modo no HUD) ---- */
  rpm?: number;
  throttle?: number;
  driveMode?: DriveMode;
  transmissionMode?: TransmissionMode;
  onCycleDriveMode?: () => void;
}

/**
 * Velocímetro digital + marcha (HUD enxuto).
 * Mantém o nome/assinatura do componente legado para não quebrar imports;
 * RPM, arco de LEDs, tremor, selo 200+ e modo de condução saíram do HUD.
 */
export const ArcTachometerHud = React.memo(function ArcTachometerHud({
  speedKmh,
  gear,
  gearLabel,
  compact = false,
}: ArcTachometerHudProps) {
  const roundedSpeed = Math.min(999, Math.max(0, Math.round(speedKmh)));
  const speedText = String(roundedSpeed).padStart(3, '0');
  const gearDisplay = formatGear(gear, gearLabel);
  const gearAria = gearDisplay.suffix ? `${gearDisplay.main}ª` : gearDisplay.main;

  return (
    <div
      className={`cr-speed${compact ? ' is-compact' : ''}`}
      role="group"
      aria-label={`Velocidade ${roundedSpeed} km/h, marcha ${gearAria}`}
    >
      <div
        className={`cr-speed-gear${gearDisplay.reverse ? ' is-reverse' : ''}`}
        data-testid="hud-gear"
        aria-hidden="true"
      >
        {gearDisplay.main}
        {gearDisplay.suffix && <small>{gearDisplay.suffix}</small>}
      </div>
      <div className="cr-speed-main">
        <div className="cr-speed-readout" data-testid="hud-speed">
          <span className="cr-speed-value">{speedText}</span>
          <span className="cr-speed-unit">km/h</span>
        </div>
      </div>
    </div>
  );
});
