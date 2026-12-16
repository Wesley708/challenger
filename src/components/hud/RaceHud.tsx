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
  countdownLights,
  totalRaceMs,
  onStartRace,
  compact = false,
}: RaceStartBannerProps) {
  if (racePhase === 'racing' && totalRaceMs >= 2100) {
    return null;
  }

  const fadingOut = racePhase === 'racing' && totalRaceMs >= 1500;
  const label =
    racePhase === 'ready'
      ? 'INICIAR LARGADA'
      : racePhase === 'countdown'
        ? 'PREPARE-SE'
        : 'LARGADA! VAI!';

  const bannerRibbon = (
    <div
      className={`relative flex flex-col items-center ${
        compact ? 'w-[min(74vw,380px)]' : 'w-[min(92vw,540px)]'
      }`}
    >
      {/* Top Luminous Golden Hairline */}
      <div className="h-[1.5px] w-full bg-[linear-gradient(90deg,transparent_0%,rgba(253,224,71,0.88)_28%,rgba(255,251,235,0.98)_50%,rgba(253,224,71,0.88)_72%,transparent_100%)] shadow-[0_0_14px_rgba(251,191,36,0.78)]" />

      {/* Translucent Golden Glow Ribbon (No Dark Opaque Box) */}
      <div
        className={`w-full flex flex-col items-center justify-center bg-[linear-gradient(90deg,transparent_0%,rgba(217,119,6,0.22)_16%,rgba(245,158,11,0.40)_50%,rgba(217,119,6,0.22)_84%,transparent_100%)] ${
          compact ? 'py-2 px-6' : 'py-2.5 sm:py-3 px-8'
        }`}
      >
        <div className="relative inline-block font-display font-extrabold italic uppercase tracking-[0.06em] leading-none">
          {/* Glowing Golden Outline & Soft Glow Layer */}
          <span
            aria-hidden="true"
            className={`${
              compact ? 'text-[24px]' : 'text-[28px] sm:text-[38px]'
            } text-[#fff7d6] [-webkit-text-stroke:1.5px_rgba(255,251,235,0.85)] [text-shadow:0_0_18px_rgba(251,191,36,0.95),0_0_34px_rgba(245,158,11,0.72),0_2px_6px_rgba(120,53,15,0.6)]`}
          >
            {label}
          </span>
          {/* Crisp White-to-Gold Gradient Fill */}
          <span
            className={`absolute inset-0 ${
              compact ? 'text-[24px]' : 'text-[28px] sm:text-[38px]'
            } bg-gradient-to-b from-white via-[#fef08a] to-[#f59e0b] bg-clip-text text-transparent`}
          >
            {label}
          </span>
        </div>

        {racePhase === 'ready' && (
          <div className="mt-1 flex items-center gap-1.5 opacity-90 transition-opacity">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping" />
            <span className="text-[10px] sm:text-[11px] font-mono tracking-widest text-amber-200/90 font-semibold uppercase">
              Clique para largar
            </span>
          </div>
        )}

        {racePhase === 'countdown' && (
          <div className="mt-1.5 flex items-center gap-2">
            {[1, 2, 3, 4, 5].map((idx) => {
              const lit = idx <= countdownLights;
              return (
                <span
                  key={idx}
                  className={`rounded-full transition-all duration-150 ${
                    compact ? 'w-2 h-2' : 'w-2.5 h-2.5'
                  } ${
                    lit
                      ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.95),0_0_4px_rgba(255,255,255,0.8)] border border-red-200/80'
                      : 'bg-amber-100/20 border border-amber-200/35'
                  }`}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Luminous Golden Hairline */}
      <div className="h-[1.5px] w-full bg-[linear-gradient(90deg,transparent_0%,rgba(253,224,71,0.88)_28%,rgba(255,251,235,0.98)_50%,rgba(253,224,71,0.88)_72%,transparent_100%)] shadow-[0_0_14px_rgba(251,191,36,0.78)]" />
    </div>
  );

  return (
    <div
      className={`fixed left-1/2 top-[15%] -translate-x-1/2 -translate-y-1/2 z-20 select-none transition-all duration-500 ease-out ${
        fadingOut ? 'opacity-0 scale-105' : 'opacity-100 scale-100'
      } ${racePhase === 'ready' ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      {racePhase === 'ready' ? (
        <button
          type="button"
          onClick={onStartRace}
          aria-label="Iniciar largada da corrida"
          className="group cursor-pointer bg-transparent border-0 p-0 focus:outline-none animate-gentle-pulse hover:brightness-110 active:scale-95 transition-all"
        >
          {bannerRibbon}
        </button>
      ) : (
        bannerRibbon
      )}
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     FLOATING TRANSLUCENT FINISH BANNER                     */
/* -------------------------------------------------------------------------- */

interface RaceFinishBannerProps {
  isVictory: boolean;
  position: number;
  totalRaceMs: number;
  bestLapMs: number | null;
  standings?: RaceStandingEntry[];
  onRestart: () => void;
  compact?: boolean;
}

export const RaceFinishBanner = React.memo(function RaceFinishBanner({
  isVictory,
  position,
  totalRaceMs,
  bestLapMs,
  standings = [],
  onRestart,
  compact = false,
}: RaceFinishBannerProps) {
  const label = isVictory ? 'CHEGADA · VITÓRIA!' : `CHEGADA · ${position}º LUGAR`;
  const podiumEntries = standings.slice(0, 3);
  const tailEntries = standings.slice(3);
  const compactTailPlayer = compact ? tailEntries.filter((entry) => entry.isPlayer) : tailEntries;

  const bannerRibbon = (
    <div
      className={`relative flex flex-col items-center ${
        compact ? 'w-[min(80vw,390px)]' : 'w-[min(92vw,560px)]'
      }`}
    >
      {/* Top Luminous Golden Hairline */}
      <div className="h-[1.5px] w-full bg-[linear-gradient(90deg,transparent_0%,rgba(253,224,71,0.88)_28%,rgba(255,251,235,0.98)_50%,rgba(253,224,71,0.88)_72%,transparent_100%)] shadow-[0_0_14px_rgba(251,191,36,0.78)]" />

      {/* Translucent Golden Glow Ribbon (No Dark Opaque Box) */}
      <div
        className={`w-full flex flex-col items-center justify-center bg-[linear-gradient(90deg,transparent_0%,rgba(217,119,6,0.22)_16%,rgba(245,158,11,0.40)_50%,rgba(217,119,6,0.22)_84%,transparent_100%)] ${
          compact ? 'py-1.5 px-4' : 'py-2 sm:py-2.5 px-8'
        }`}
      >
        <div className="relative inline-block font-display font-extrabold italic uppercase tracking-[0.06em] leading-none whitespace-nowrap">
          <span
            aria-hidden="true"
            className={`${
              compact ? 'text-[20px]' : 'text-[25px] sm:text-[34px]'
            } text-[#fff7d6] [-webkit-text-stroke:1.5px_rgba(255,251,235,0.85)] [text-shadow:0_0_18px_rgba(251,191,36,0.95),0_0_34px_rgba(245,158,11,0.72),0_2px_6px_rgba(120,53,15,0.6)]`}
          >
            {label}
          </span>
          <span
            className={`absolute inset-0 ${
              compact ? 'text-[20px]' : 'text-[25px] sm:text-[34px]'
            } bg-gradient-to-b from-white via-[#fef08a] to-[#f59e0b] bg-clip-text text-transparent`}
          >
            {label}
          </span>
        </div>
      </div>

      {/* Bottom Luminous Golden Hairline */}
      <div className="h-[1.5px] w-full bg-[linear-gradient(90deg,transparent_0%,rgba(253,224,71,0.88)_28%,rgba(255,251,235,0.98)_50%,rgba(253,224,71,0.88)_72%,transparent_100%)] shadow-[0_0_14px_rgba(251,191,36,0.78)]" />
    </div>
  );

  return (
    <>
      <div
        className={`fixed left-1/2 -translate-x-1/2 z-20 select-none pointer-events-none ${
          compact ? 'top-2.5' : 'top-3.5 sm:top-5'
        }`}
      >
        {bannerRibbon}
      </div>

      <div
        className={`fixed left-1/2 -translate-x-1/2 z-20 select-none pointer-events-auto ${
          compact ? 'bottom-2.5 w-[min(92vw,420px)]' : 'bottom-4 sm:bottom-6 w-[min(94vw,480px)]'
        }`}
      >
        <div
          className={`rounded-2xl border border-amber-300/30 bg-[#0b101b]/72 backdrop-blur-md shadow-[0_14px_40px_rgba(0,0,0,0.65)] ${
            compact ? 'p-2.5' : 'p-3.5 sm:p-4'
          }`}
        >
          {/* Podium (1º, 2º, 3º) */}
          {podiumEntries.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5">
              {podiumEntries.map((entry) => {
                const medalBadge =
                  entry.position === 1
                    ? 'text-amber-300 border-amber-400/50 bg-amber-500/18'
                    : entry.position === 2
                      ? 'text-slate-200 border-slate-300/40 bg-slate-300/12'
                      : 'text-orange-300 border-orange-400/40 bg-orange-500/12';
                return (
                  <div
                    key={`${entry.position}-${entry.name}`}
                    className={`rounded-xl border px-2 ${
                      compact ? 'py-1.5' : 'py-2'
                    } flex flex-col gap-0.5 ${
                      entry.isPlayer
                        ? 'border-amber-300/60 bg-amber-500/15'
                        : 'border-white/10 bg-white/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold border ${medalBadge}`}
                      >
                        {entry.position === 1 && <Trophy className="w-2.5 h-2.5" />}
                        {entry.position}º
                      </span>
                      {entry.isPlayer && (
                        <span className="text-[9px] font-bold tracking-wider text-amber-300">
                          VOCÊ
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: entry.colorHex }}
                      />
                      <span className="text-[11px] font-semibold text-white truncate">
                        {entry.name}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {compactTailPlayer.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1.5">
              {compactTailPlayer.map((entry) => (
                <div
                  key={`${entry.position}-${entry.name}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] ${
                    entry.isPlayer
                      ? 'border-amber-300/50 bg-amber-500/15 text-white font-semibold'
                      : 'border-white/10 bg-white/5 text-zinc-300'
                  }`}
                >
                  <span className="font-mono text-zinc-400">{entry.position}º</span>
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: entry.colorHex }}
                  />
                  <span>{entry.name}</span>
                  {entry.isPlayer && (
                    <span className="text-[9px] font-bold tracking-wider text-amber-300">
                      VOCÊ
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Race Timings */}
          <div className={`${compact ? 'mt-2 gap-1.5' : 'mt-2.5 gap-2'} grid grid-cols-2`}>
            <div
              className={`rounded-xl border border-white/10 bg-white/5 ${
                compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
              } flex items-center justify-between gap-2`}
            >
              <span className="text-[9px] sm:text-[10px] font-semibold tracking-wider text-zinc-300 uppercase">
                Tempo Total
              </span>
              <span className="font-mono text-xs sm:text-sm font-bold text-white tabular-nums">
                {formatRaceTime(totalRaceMs)}
              </span>
            </div>
            <div
              className={`rounded-xl border border-white/10 bg-white/5 ${
                compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
              } flex items-center justify-between gap-2`}
            >
              <span className="text-[9px] sm:text-[10px] font-semibold tracking-wider text-zinc-300 uppercase">
                Melhor Volta
              </span>
              <span className="font-mono text-xs sm:text-sm font-bold text-amber-300 tabular-nums">
                {bestLapMs !== null ? formatRaceTime(bestLapMs) : '--:--.-'}
              </span>
            </div>
          </div>

          {/* Restart CTA */}
          <button
            type="button"
            onClick={onRestart}
            className={`${
              compact ? 'mt-2 py-2 text-xs' : 'mt-2.5 py-2.5 text-sm'
            } w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-red-600 hover:brightness-110 active:scale-[0.99] text-white font-display font-bold uppercase tracking-wider shadow-[0_6px_20px_rgba(245,158,11,0.35)] transition-all cursor-pointer`}
          >
            <RotateCcw className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
            <span>CORRER NOVAMENTE</span>
          </button>
        </div>
      </div>
    </>
  );
});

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

