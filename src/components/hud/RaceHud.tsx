import React from 'react';
import { Flag, Radio, RotateCcw, Trophy } from 'lucide-react';
import type { RacePhase, RaceStandingEntry } from '../../engine/vehicles/carMechanics';


export function formatRaceTime(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function getOrdinalSuffix(position: number): string {
  if (position === 1) return 'ST';
  if (position === 2) return 'ND';
  if (position === 3) return 'RD';
  return 'TH';
}

interface RaceHudStripProps {
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  lapTimeMs: number;
  compact?: boolean;
}

export const RaceHudStrip = React.memo(function RaceHudStrip({
  lap,
  totalLaps,
  position,
  totalRacers,
  lapTimeMs,
  compact = false,
}: RaceHudStripProps) {
  return (
    <div className="pointer-events-none select-none flex flex-col items-start">
      {/* Position Block: 3RD + POSIÇÃO /5 */}
      <div className="flex items-end gap-1.5 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
        <div className="flex items-start font-display font-bold italic leading-none tracking-tight text-white">
          <span className={compact ? 'text-[34px]' : 'text-[42px] sm:text-[48px]'}>
            {position}
          </span>
          <span
            className={`${
              compact ? 'text-[14px] mt-1' : 'text-[17px] sm:text-[20px] mt-1.5'
            } ml-0.5 tracking-normal text-white`}
          >
            {getOrdinalSuffix(position)}
          </span>
        </div>

        <div className="flex flex-col justify-end leading-none pb-0.5">
          <span
            className={`${
              compact ? 'text-[9px]' : 'text-[10px] sm:text-[11px]'
            } font-display font-semibold italic tracking-[0.14em] text-zinc-200/95 uppercase`}
          >
            POSIÇÃO
          </span>
          <span
            className={`${
              compact ? 'text-[18px]' : 'text-[22px] sm:text-[25px]'
            } font-display font-bold italic text-white/95 -mt-0.5`}
          >
            /{totalRacers}
          </span>
        </div>
      </div>

      {/* Lap & Real-Time Neon-White/Cyan Elapsed Time */}
      <div className="mt-0.5 flex items-baseline gap-2.5 sm:gap-3 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
        <div className="flex items-baseline gap-1 font-display italic">
          <span
            className={`${
              compact ? 'text-[11px]' : 'text-[12px] sm:text-[13px]'
            } font-semibold tracking-wider text-zinc-100/95`}
          >
            VOLTA
          </span>
          <span
            className={`${
              compact ? 'text-[14px]' : 'text-[16px] sm:text-[18px]'
            } font-bold text-white`}
          >
            {lap}/{totalLaps}
          </span>
        </div>

        <span
          className={`${
            compact ? 'text-[14px]' : 'text-[16px] sm:text-[18px]'
          } font-display font-bold italic tracking-wider text-[#e4fbff]`}
          style={{
            fontVariantNumeric: 'tabular-nums',
            textShadow: '0 0 10px rgba(34, 211, 238, 0.78), 0 0 2px rgba(255, 255, 255, 0.9)',
          }}
        >
          {formatRaceTime(lapTimeMs)}
        </span>
      </div>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     FLOATING TRANSLUCENT START BANNER                      */
/* -------------------------------------------------------------------------- */

interface RaceStartBannerProps {
  racePhase: RacePhase;
  countdownLights: number;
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
  // GO flash: curto e limpo (~0.9 s) — some sozinho, sem sobrepor o pórtico depois.
  if (racePhase === 'racing' && totalRaceMs >= 950) {
    return null;
  }

  // READY: o pórtico 3D é o protagonista. HUD apenas um pill discreto no rodapé.
  if (racePhase === 'ready') {
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex select-none justify-center pb-[12px] sm:pb-[20px]">
        <button
          type="button"
          onClick={onStartRace}
          aria-label="Iniciar largada da corrida (Enter ou clique)"
          data-testid="start-race-pill"
          className={`ch-start-pill ch-start-in pointer-events-auto group cursor-pointer inline-flex items-center gap-2 rounded-full border border-amber-300/35 bg-[#0b0e16]/72 backdrop-blur-md px-3.5 py-2 text-zinc-50 shadow-[0_6px_22px_rgba(0,0,0,0.45)] transition-[background-color,border-color,transform] duration-200 hover:border-amber-200/70 hover:bg-[#121620]/85 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60 ${
            compact ? 'sm:px-3.5' : 'sm:px-4 sm:py-2.5'
          }`}
        >
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-400/15 text-amber-300">
            <Flag className="h-3 w-3" />
          </span>
          <span
            className={`font-display font-bold uppercase italic tracking-[0.08em] text-white ${
              compact ? 'text-[11px]' : 'text-[12px] sm:text-[13px]'
            }`}
          >
            Iniciar largada
          </span>
          <span className="h-3.5 w-px bg-white/15" aria-hidden="true" />
          <span
            className={`font-mono uppercase tracking-[0.12em] text-zinc-300/85 ${
              compact ? 'text-[9px]' : 'text-[10px]'
            }`}
          >
            <span className="rounded border border-white/20 bg-white/10 px-1 py-px text-zinc-100">
              Enter
            </span>{' '}
            ou clique
          </span>
        </button>
      </div>
    );
  }

  // COUNTDOWN: mínimo no rodapé — os 5 pods do pórtico contam na tela (sem bolinhas duplicadas).
  if (racePhase === 'countdown') {
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex select-none justify-center pb-[14px] sm:pb-[22px]">
        <div
          data-testid="countdown-pill"
          className="ch-start-pill inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#0b0e16]/62 backdrop-blur-md px-3.5 py-1.5 shadow-[0_4px_16px_rgba(0,0,0,0.4)]"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-red-500/90 shadow-[0_0_8px_rgba(239,68,68,0.8)]" />
          <span
            className={`font-display font-semibold uppercase italic tracking-[0.16em] text-zinc-100/90 ${
              compact ? 'text-[10px]' : 'text-[11px] sm:text-[12px]'
            }`}
          >
            Prepare-se
          </span>
        </div>
      </div>
    );
  }

  // GO: flash único no centro (pods já verdes no pórtico); animação one-shot, sem loop.
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[36%] z-20 flex -translate-y-1/2 select-none justify-center">
      <span
        data-testid="go-flash"
        className={`ch-go-flash font-display font-extrabold italic uppercase leading-none text-[#f4fff6] ${
          compact ? 'text-[54px]' : 'text-[72px] sm:text-[96px]'
        }`}
      >
        Vai!
      </span>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     FLOATING TRANSLUCENT FINISH BANNER                     */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/*          FINISH BANNER — extraído para RaceFinishBanner.tsx              */
/* -------------------------------------------------------------------------- */

export { RaceFinishBanner, type RaceFinishBannerProps } from './RaceFinishBanner';

/* -------------------------------------------------------------------------- */
/*                            RACE FINISH OVERLAY                             */
/* -------------------------------------------------------------------------- */

interface RaceFinishOverlayProps {
  isVictory: boolean;
  position: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  standings: RaceStandingEntry[];
  vehicleName?: string;
  onRestart: () => void;
  onContinue: () => void;
}

export function RaceFinishOverlay({
  isVictory,
  position,
  totalRaceMs,
  bestLapMs,
  standings,
  vehicleName = 'Dodge Challenger R/T 426',
  onRestart,
  onContinue,
}: RaceFinishOverlayProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090b12]/85 p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/20 bg-[#121622] p-6 shadow-[0_24px_60px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-3">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center ${
              isVictory
                ? 'bg-amber-500/20 text-amber-400 border border-amber-400/40'
                : 'bg-red-500/15 text-red-400 border border-red-400/30'
            }`}
          >
            {isVictory ? <Trophy className="w-6 h-6" /> : <Flag className="w-6 h-6" />}
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              {isVictory ? 'VITÓRIA!' : `FIM DE CORRIDA · ${position}º LUGAR`}
            </h2>
            <p className="text-xs text-zinc-400">
              {isVictory
                ? `Você venceu a corrida de 3 voltas no ${vehicleName}!`
                : 'Bandeira quadriculada! Tente novamente para alcançar a liderança.'}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-[#181d2c] border border-white/10 px-3.5 py-2.5">
            <div className="text-[10px] font-semibold tracking-wider text-zinc-400">TEMPO TOTAL</div>
            <div className="mt-0.5 font-mono text-lg font-bold text-white">
              {formatRaceTime(totalRaceMs)}
            </div>
          </div>
          <div className="rounded-xl bg-[#181d2c] border border-white/10 px-3.5 py-2.5">
            <div className="text-[10px] font-semibold tracking-wider text-zinc-400">MELHOR VOLTA</div>
            <div className="mt-0.5 font-mono text-lg font-bold text-amber-300">
              {bestLapMs ? formatRaceTime(bestLapMs) : '--:--.-'}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl bg-[#181d2c] border border-white/10 divide-y divide-white/8">
          {standings.map((entry) => (
            <div
              key={entry.name}
              className={`flex items-center justify-between px-3.5 py-2 text-xs ${
                entry.isPlayer ? 'bg-red-500/10 font-semibold text-white' : 'text-zinc-300'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono w-5 text-zinc-400">{entry.position}º</span>
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: entry.colorHex }}
                />
                <span>{entry.name}</span>
              </div>
              {entry.isPlayer && (
                <span className="text-[10px] font-bold tracking-wider text-red-400">VOCÊ</span>
              )}
            </div>
          ))}
        </div>

        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onRestart}
            className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-display font-semibold text-sm py-2.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Correr Novamente</span>
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-zinc-200 text-sm font-medium transition-colors cursor-pointer"
          >
            Continuar
          </button>
        </div>
      </div>
    </div>
  );
}
