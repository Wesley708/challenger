import React, { useEffect, useRef } from 'react';
import {
  Car,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Monitor,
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
import {
  GRAPHICS_QUALITY_OPTIONS,
  GRAPHICS_QUALITY_PRESETS,
  type GraphicsQualityId,
  type ResolvedGraphicsQuality,
} from '../../engine/scene/graphicsQuality';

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
  graphicsQuality: GraphicsQualityId;
  resolvedGraphicsQuality: ResolvedGraphicsQuality | null;
  graphicsOpen: boolean;
  onToggleGraphics: () => void;
  onChangeGraphicsQuality: (quality: GraphicsQualityId) => void;
}

export const TopControlsBar = React.memo(function TopControlsBar({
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
  graphicsQuality,
  resolvedGraphicsQuality,
  graphicsOpen,
  onToggleGraphics,
  onChangeGraphicsQuality,
}: TopControlsBarProps) {
  const { timeStr, isNight } = formatTimeOfDay(currentTime);
  const spec = CAR_SPECS[selectedCarId];
  const resolvedId: ResolvedGraphicsQuality =
    resolvedGraphicsQuality ?? (graphicsQuality === 'auto' ? 'high' : graphicsQuality);
  const activePresetLabel = GRAPHICS_QUALITY_PRESETS[resolvedId].shortLabel;
  const activePresetFullLabel = GRAPHICS_QUALITY_PRESETS[resolvedId].label;
  const graphicsButtonText =
    graphicsQuality === 'auto' ? `AUTO·${activePresetLabel}` : activePresetLabel;
  const graphicsButtonFullText =
    graphicsQuality === 'auto'
      ? `Automático (${activePresetFullLabel})`
      : GRAPHICS_QUALITY_PRESETS[resolvedId].label;

  const timeWrapRef = useRef<HTMLDivElement | null>(null);
  const graphicsWrapRef = useRef<HTMLDivElement | null>(null);

  // Fecha os popovers ao clicar/tocar fora deles (o painel de pausa e o canvas ficam limpos).
  useEffect(() => {
    if (!timePickerOpen && !graphicsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (timePickerOpen && timeWrapRef.current && !timeWrapRef.current.contains(target)) {
        onToggleTimePicker();
      }
      if (graphicsOpen && graphicsWrapRef.current && !graphicsWrapRef.current.contains(target)) {
        onToggleGraphics();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [timePickerOpen, graphicsOpen, onToggleTimePicker, onToggleGraphics]);

  // Esc fecha o popover de horário sem pausar a corrida (mesmo comportamento do popover de gráficos).
  useEffect(() => {
    if (!timePickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onToggleTimePicker();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [timePickerOpen, onToggleTimePicker]);

  return (
    <div
      className={`fixed top-0 right-0 z-20 flex flex-col items-end ${
        compactHud ? 'p-3 gap-2' : 'p-4 sm:p-5 gap-2.5'
      }`}
    >
      <div className={`flex items-center ${compactHud ? 'gap-1' : 'gap-2.5 sm:gap-3'}`}>
        {/* Time of Day Button & Popover */}
        <div ref={timeWrapRef} className="relative shrink-0">
          <button
            type="button"
            onClick={onToggleTimePicker}
            aria-label={`Horário do dia: ${timeStr} — ajustar (Q / E)`}
            aria-haspopup="dialog"
            aria-expanded={timePickerOpen}
            title={`Horário do dia: ${timeStr} (Q / E)`}
            className={`${
              compactHud
                ? 'h-9 px-2.5 rounded-xl gap-1.5'
                : 'h-11 sm:h-12 px-3.5 gap-2 rounded-2xl'
            } border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer ${
              timePickerOpen ? 'bg-[#1e293b]/80 border-amber-300/70' : ''
            }`}
          >
            {isNight ? (
              <Moon
                className={`${compactHud ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-sky-300`}
                strokeWidth={2.2}
              />
            ) : (
              <Sun
                className={`${compactHud ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-amber-400`}
                strokeWidth={2.2}
              />
            )}
            <span
              className={`font-display font-bold tracking-wider tabular-nums ${
                compactHud ? 'text-[11px]' : 'text-xs sm:text-sm'
              }`}
            >
              {timeStr}
            </span>
          </button>

          {timePickerOpen && (
            <div
              role="dialog"
              aria-label="Ciclo dia e noite"
              className="absolute left-0 top-full mt-2 w-72 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-5.5rem)] overflow-y-auto rounded-2xl border border-white/25 bg-[#0b0f17]/95 p-3.5 sm:p-4 shadow-[0_20px_50px_rgba(0,0,0,0.7)] backdrop-blur-xl z-30 space-y-3.5 text-left [scrollbar-width:thin]"
            >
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
                  aria-label="Horário do dia (00:00 a 24:00)"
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
                    aria-label={item.label}
                    title={item.label}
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

        {/* Graphics Quality Button & Popover */}
        <div ref={graphicsWrapRef} className="relative shrink-0">
          <button
            type="button"
            onClick={onToggleGraphics}
            aria-label={`Qualidade gráfica: ${graphicsButtonFullText} (tecla G)`}
            aria-haspopup="dialog"
            aria-expanded={graphicsOpen}
            title={`Gráficos: ${graphicsButtonFullText} — Desempenho / Equilibrado / Alto / Ultra (G)`}
            className={`${
              compactHud
                ? 'w-9 h-9 rounded-xl justify-center'
                : 'h-11 sm:h-12 px-3.5 rounded-2xl gap-2'
            } border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer ${
              graphicsOpen ? 'bg-[#1e293b]/80 border-cyan-300/70' : ''
            }`}
          >
            <Monitor
              className={`${compactHud ? 'w-4 h-4' : 'w-4 h-4'} text-cyan-300`}
              strokeWidth={2.2}
            />
            {compactHud ? (
              <span className="sr-only">{graphicsButtonText}</span>
            ) : (
              <span className="font-display text-xs sm:text-sm font-bold tracking-wider">
                {graphicsButtonText}
              </span>
            )}
          </button>

          {graphicsOpen && (
            <div
              role="dialog"
              aria-label="Qualidade gráfica"
              className="absolute left-0 top-full mt-2 w-72 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-5.5rem)] overflow-y-auto rounded-2xl border border-white/25 bg-[#0b0f17]/95 p-3.5 sm:p-4 shadow-[0_20px_50px_rgba(0,0,0,0.7)] backdrop-blur-xl z-30 space-y-2 text-left [scrollbar-width:thin]"
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold uppercase tracking-wider text-white/80">
                  Qualidade Gráfica
                </span>
                <span className="font-display text-[10px] font-bold text-cyan-300 uppercase tracking-wider">
                  {activePresetLabel}
                </span>
              </div>
              <div className="space-y-1.5">
                {GRAPHICS_QUALITY_OPTIONS.map((option) => {
                  const active = graphicsQuality === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => onChangeGraphicsQuality(option.id)}
                      aria-pressed={active}
                      className={`w-full text-left rounded-xl border px-3 py-1.5 sm:py-2 transition-colors cursor-pointer ${
                        active
                          ? 'border-cyan-300/80 bg-cyan-400/20 shadow-[0_0_14px_rgba(34,211,238,0.25)]'
                          : 'border-white/10 bg-white/5 hover:bg-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-xs font-bold text-white">
                          {option.label}
                          {option.id === 'auto' && resolvedGraphicsQuality
                            ? ` (${GRAPHICS_QUALITY_PRESETS[resolvedGraphicsQuality].label})`
                            : ''}
                        </span>
                        {active && (
                          <span className="text-[9px] font-display font-bold uppercase tracking-wider text-cyan-200">
                            ativo
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] leading-snug text-white/55 mt-0.5">{option.description}</p>
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-white/45 leading-snug pt-1 border-t border-white/10">
                Tecla <span className="font-bold text-white/75">G</span> alterna. A resolução se ajusta
                sozinha para segurar o FPS.
              </p>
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
              compactHud ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12'
            } relative shrink-0 rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer disabled:opacity-60`}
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
            compactHud ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12'
          } shrink-0 rounded-full border flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer ${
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
            compactHud ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12'
          } shrink-0 rounded-full border flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer ${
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
            compactHud ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12'
          } shrink-0 rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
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
              compactHud ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12'
            } shrink-0 rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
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
            compactHud ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12'
          } shrink-0 rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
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
            compactHud ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12'
          } shrink-0 rounded-full border border-white/45 bg-[#0f172a]/55 shadow-[0_4px_16px_rgba(0,0,0,0.34),inset_0_1px_1px_rgba(255,255,255,0.42)] flex items-center justify-center text-white hover:bg-[#1e293b]/70 active:scale-95 transition-all cursor-pointer`}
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
});
