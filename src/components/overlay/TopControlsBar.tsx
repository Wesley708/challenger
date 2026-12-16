import React from 'react';
import {
  Car,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  SlidersHorizontal,
  Sun,
  Users,
  Video,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';

export interface TopControlsBarProps {
  compactHud: boolean;
  currentTime: number;
  timePickerOpen: boolean;
  onToggleTimePicker: () => void;
  onSetTime: (hour: number) => void;
  onAdjustTime: (delta: number) => void;
  formatTimeOfDay: (hour: number) => { timeStr: string; isNight: boolean };
  selectedCarId: CarModelId;
  switchingCar: boolean;
  carHudVisible: boolean;
  onCycleCar: () => void;
  npcOpen: boolean;
  onToggleNpc: () => void;
  tuningOpen: boolean;
  onToggleTuning: () => void;
  onCycleCamera: () => void;
  audioOn: boolean;
  volume: number;
  volumeHudVisible: boolean;
  onToggleAudio: () => void;
  muteBtnRef: React.RefObject<HTMLButtonElement | null>;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  paused: boolean;
  onTogglePause: () => void;
  showFps: boolean;
  fps: number;
}

export function TopControlsBar({
  compactHud,
  currentTime,
  timePickerOpen,
  onToggleTimePicker,
  onSetTime,
  onAdjustTime,
  formatTimeOfDay,
  selectedCarId,
  switchingCar,
  carHudVisible,
  onCycleCar,
  npcOpen,
  onToggleNpc,
  tuningOpen,
  onToggleTuning,
  onCycleCamera,
  audioOn,
  volume,
  volumeHudVisible,
  onToggleAudio,
  muteBtnRef,
  isFullscreen,
  onToggleFullscreen,
  paused,
  onTogglePause,
  showFps,
  fps,
}: TopControlsBarProps) {
  const { timeStr, isNight } = formatTimeOfDay(currentTime);
  const spec = CAR_SPECS[selectedCarId];

  return (
    <div
      className={`fixed top-0 right-0 z-20 flex flex-col items-end ${
        compactHud ? 'p-3 gap-2' : 'p-4 sm:p-5 gap-2.5'
      }`}
    >
      <div className={`flex items-center ${compactHud ? 'gap-1.5' : 'gap-2.5 sm:gap-3'}`}>
        {/* Time of Day Button & Popover */}
        <div className="relative">
          <button
            type="button"
            onClick={onToggleTimePicker}
            aria-label="Ajustar horário do dia"
            title="Horário do dia (Q / E)"
            className="h-11 sm:h-12 px-3.5 rounded-2xl border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center gap-2 text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer"
          >
            {isNight ? (
              <Moon className="w-4 h-4 text-sky-300" strokeWidth={2.2} />
            ) : (
              <Sun className="w-4 h-4 text-amber-400" strokeWidth={2.2} />
            )}
            <span className="font-display text-xs sm:text-sm font-bold tracking-wider">{timeStr}</span>
          </button>

          {timePickerOpen && (
            <div className="absolute right-0 top-full mt-2 w-72 rounded-2xl border border-white/25 bg-[#0b0f17]/95 p-4 shadow-[0_20px_50px_rgba(0,0,0,0.7)] backdrop-blur-xl z-30 space-y-3.5 text-left">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold uppercase tracking-wider text-white/80">Ciclo Dia / Noite</span>
                <span className="font-display text-xs font-bold text-amber-300">{timeStr}</span>
              </div>

              {/* Slider 00:00 - 23:59 */}
              <div className="space-y-1">
                <input
                  type="range"
                  min={0}
                  max={24}
                  step={0.05}
                  value={currentTime}
                  onChange={(e) => onSetTime(parseFloat(e.target.value))}
                  className="w-full accent-amber-400 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-white/50 font-display">
                  <span>00:00</span>
                  <span>06:00</span>
                  <span>12:00</span>
                  <span>18:00</span>
                  <span>24:00</span>
                </div>
              </div>

              {/* Quick Shortcut Buttons */}
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { hour: 6, label: '06:00 Amanhecer' },
                  { hour: 12, label: '12:00 Meio-Dia' },
                  { hour: 17.5, label: '17:30 Pôr do Sol' },
                  { hour: 22, label: '22:00 Noite' },
                ].map((item) => (
                  <button
                    key={item.hour}
                    type="button"
                    onClick={() => onSetTime(item.hour)}
                    className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 py-1.5 px-1 font-display text-[10px] font-bold text-white/90 text-center transition-colors cursor-pointer"
                  >
                    {item.label.split(' ')[0]}
                  </button>
                ))}
              </div>

              {/* Tactile -1h [Q] and +1h [E] buttons */}
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => onAdjustTime(-1)}
                  className="rounded-xl border border-white/20 bg-black/40 hover:bg-black/60 py-2 font-display text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> -1h [Q]
                </button>
                <button
                  type="button"
                  onClick={() => onAdjustTime(1)}
                  className="rounded-xl border border-white/20 bg-black/40 hover:bg-black/60 py-2 font-display text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  +1h [E] <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Car Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={onCycleCar}
            disabled={switchingCar}
            aria-label={`Trocar carro (${spec.shortName})`}
            title={`Trocar carro: ${spec.name}`}
            className={`${
              compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
            } relative rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer disabled:opacity-60`}
          >
            <Car className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
            <span
              className="absolute bottom-1.5 right-1.5 w-2 h-2 rounded-full border border-white/80 shadow-sm"
              style={{ backgroundColor: spec.swatchHex }}
            />
          </button>

          {carHudVisible && (
            <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-2 rounded-lg border border-white/25 bg-[#0b0f17]/92 px-2.5 py-1.5 shadow-[0_10px_24px_rgba(0,0,0,0.55)] flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: spec.swatchHex }}
              />
              <span className="font-display text-[11px] font-bold text-white leading-none">
                {switchingCar ? 'Trocando...' : spec.shortName}
              </span>
            </div>
          )}
        </div>

        {/* NPC Tuning Button */}
        <button
          type="button"
          onClick={onToggleNpc}
          aria-label="Configurar NPCs"
          aria-expanded={npcOpen}
          title="NPCs & Rivais (Q)"
          className={`${
            compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
          } rounded-full border flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer ${
            npcOpen
              ? 'border-white bg-white/35 shadow-[0_0_18px_rgba(255,255,255,0.55),inset_0_1px_1px_rgba(255,255,255,0.65)]'
              : 'border-white/45 bg-[#0f172a]/55 hover:bg-[#1e293b]/70 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)]'
          }`}
        >
          <Users className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
        </button>

        {/* Handling Tuning Button */}
        <button
          type="button"
          onClick={onToggleTuning}
          aria-label="Configurar dirigibilidade"
          aria-expanded={tuningOpen}
          title="Dirigibilidade (E)"
          className={`${
            compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
          } rounded-full border flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer ${
            tuningOpen
              ? 'border-cyan-300 bg-cyan-400/35 shadow-[0_0_18px_rgba(34,211,238,0.55),inset_0_1px_1px_rgba(255,255,255,0.55)]'
              : 'border-white/45 bg-[#0f172a]/55 hover:bg-[#1e293b]/70 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)]'
          }`}
        >
          <SlidersHorizontal className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
        </button>

        {/* Camera Button */}
        <button
          type="button"
          onClick={onCycleCamera}
          aria-label="Alternar câmera"
          title="Câmera (C)"
          className={`${
            compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
          } rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
        >
          <Video className={compactHud ? 'w-4 h-4 fill-white' : 'w-5 h-5 fill-white'} strokeWidth={1.8} />
        </button>

        {/* Audio Mute/Volume Button */}
        <div className="relative">
          <button
            ref={muteBtnRef}
            type="button"
            onClick={onToggleAudio}
            aria-label={audioOn && volume > 0 ? `Silenciar som (volume ${volume}%)` : 'Ativar som'}
            title={
              audioOn && volume > 0
                ? `Som: ${volume}% (Scroll para ajustar 0–100)`
                : 'Som desativado (Scroll para aumentar 0–100)'
            }
            className={`${
              compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
            } rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
          >
            {!audioOn || volume === 0 ? (
              <VolumeX className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
            ) : volume < 50 ? (
              <Volume1 className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
            ) : (
              <Volume2 className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
            )}
          </button>

          {volumeHudVisible && (
            <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-2 w-16 rounded-lg border border-white/25 bg-[#0b0f17]/92 px-2 py-1.5 shadow-[0_10px_24px_rgba(0,0,0,0.55)] flex flex-col items-center gap-1">
              <span className="font-display text-[11px] font-bold tabular-nums text-white leading-none whitespace-nowrap">
                {audioOn ? volume : 0}%
              </span>
              <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full bg-cyan-400 transition-[width] duration-75"
                  style={{ width: `${audioOn ? volume : 0}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Fullscreen Button */}
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          className={`${
            compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
          } rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
        >
          {isFullscreen ? (
            <Minimize className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
          ) : (
            <Maximize className={compactHud ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={2.2} />
          )}
        </button>

        {/* Pause Button */}
        <button
          type="button"
          onClick={onTogglePause}
          aria-label={paused ? 'Retomar corrida' : 'Pausar corrida'}
          title={paused ? 'Retomar (Esc)' : 'Pausar (Esc)'}
          className={`${
            compactHud ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'
          } rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
        >
          {paused ? (
            <Play
              className={compactHud ? 'w-4 h-4 fill-white ml-0.5' : 'w-5 h-5 fill-white ml-0.5'}
              strokeWidth={2}
            />
          ) : (
            <Pause
              className={compactHud ? 'w-4 h-4 fill-white' : 'w-5 h-5 fill-white'}
              strokeWidth={2}
            />
          )}
        </button>
      </div>

      {/* FPS Display */}
      {showFps && (
        <div className="pointer-events-none select-none flex items-baseline gap-1 font-display italic pr-0.5">
          <span
            className={`${
              compactHud ? 'text-[14px]' : 'text-[16px] sm:text-[18px]'
            } font-bold tracking-wider ${
              fps >= 50 ? 'text-[#e4fbff]' : fps >= 30 ? 'text-[#fef08a]' : 'text-[#fca5a5]'
            }`}
            style={{
              fontVariantNumeric: 'tabular-nums',
              textShadow:
                fps >= 50
                  ? '0 0 10px rgba(34, 211, 238, 0.78), 0 0 2px rgba(255, 255, 255, 0.9)'
                  : fps >= 30
                    ? '0 0 10px rgba(250, 204, 21, 0.72), 0 0 2px rgba(255, 255, 255, 0.75)'
                    : '0 0 10px rgba(248, 113, 113, 0.78), 0 0 2px rgba(255, 255, 255, 0.75)',
            }}
          >
            {fps}
          </span>
          <span
            className={`${
              compactHud ? 'text-[11px]' : 'text-[12px] sm:text-[13px]'
            } font-semibold tracking-wider text-zinc-100/95`}
          >
            FPS
          </span>
        </div>
      )}
    </div>
  );
}
