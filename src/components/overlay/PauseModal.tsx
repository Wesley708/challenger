import React from 'react';
import { Activity, Play, RotateCcw, Undo2 } from 'lucide-react';
import type { DriveMode, SteeringControlMode } from '../../engine/vehicles/carMechanics';
import {
  GRAPHICS_QUALITY_OPTIONS,
  GRAPHICS_QUALITY_PRESETS,
  type GraphicsQualityId,
  type ResolvedGraphicsQuality,
} from '../../engine/scene/graphicsQuality';

export interface PauseModalProps {
  visible: boolean;
  showFps: boolean;
  steeringMode: SteeringControlMode;
  driveMode: DriveMode;
  graphicsQuality: GraphicsQualityId;
  resolvedGraphicsQuality: ResolvedGraphicsQuality | null;
  onResume: () => void;
  onRestart: () => void;
  onToggleFps: () => void;
  onChangeGraphicsQuality: (quality: GraphicsQualityId) => void;
  onRecoverToTrack: () => void;
  onChangeSteeringMode: (mode: SteeringControlMode) => void;
  onChangeDriveMode: (mode: DriveMode) => void;
}

export function PauseModal({
  visible,
  showFps,
  steeringMode,
  driveMode,
  graphicsQuality,
  resolvedGraphicsQuality,
  onResume,
  onRestart,
  onToggleFps,
  onChangeGraphicsQuality,
  onRecoverToTrack,
  onChangeSteeringMode,
  onChangeDriveMode,
}: PauseModalProps) {
  if (!visible) return null;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/45 backdrop-blur-sm p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-modal-title"
        className="w-full max-w-xs max-h-full overflow-y-auto rounded-2xl border border-white/30 bg-white/12 backdrop-blur-xl p-4 sm:p-6 text-center shadow-[0_20px_50px_rgba(0,0,0,0.55)] [scrollbar-width:thin]"
      >
        <h2
          id="pause-modal-title"
          className="font-display text-xl font-bold italic tracking-wider text-white"
        >
          PAUSADO
        </h2>
        <div className="mt-3 sm:mt-5 flex flex-col gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full rounded-xl border border-white/40 bg-white/20 hover:bg-white/30 py-2 sm:py-2.5 font-display text-sm font-bold tracking-wider text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>RETOMAR</span>
          </button>
          <button
            type="button"
            onClick={onRestart}
            title="Reinicia a corrida do zero (Enter na tela inicial)"
            className="w-full rounded-xl border border-white/25 bg-black/30 hover:bg-black/45 py-2 sm:py-2.5 font-display text-sm font-semibold tracking-wider text-zinc-100 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>REINICIAR</span>
          </button>
          <button
            type="button"
            onClick={onRecoverToTrack}
            title="Volta o carro para a pista sem reiniciar a corrida (U)"
            className="w-full rounded-xl border border-white/25 bg-black/30 hover:bg-black/45 py-2 sm:py-2.5 font-display text-sm font-semibold tracking-wider text-zinc-100 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Undo2 className="w-4 h-4 text-amber-300" />
            <span>RECUPERAR NA PISTA <span className="text-[10px] text-white/50">[U]</span></span>
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={showFps}
            onClick={onToggleFps}
            className="w-full rounded-xl border border-white/25 bg-black/30 hover:bg-black/45 px-4 py-2 sm:py-2.5 font-display text-sm font-semibold tracking-wider text-zinc-100 flex items-center justify-between transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-300" />
              <span>MEDIDOR FPS</span>
            </span>
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                showFps
                  ? 'border-cyan-200/70 bg-cyan-400/75 shadow-[0_0_10px_rgba(34,211,238,0.55)]'
                  : 'border-white/25 bg-white/15'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                  showFps ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>
          <div className="rounded-xl border border-white/20 bg-black/30 p-2 sm:p-2.5 text-left space-y-2">
            <div role="group" aria-label="Qualidade gráfica">
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-white/70 mb-1">
                Qualidade Gráfica <span className="text-white/40">[G]</span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {GRAPHICS_QUALITY_OPTIONS.map((option) => {
                  const active = graphicsQuality === option.id;
                  const short =
                    option.id === 'auto'
                      ? 'AUTO'
                      : GRAPHICS_QUALITY_PRESETS[option.id].shortLabel;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => onChangeGraphicsQuality(option.id)}
                      aria-pressed={active}
                      aria-label={`Qualidade ${option.label}`}
                      title={option.description}
                      className={`h-7 rounded-lg font-display text-[9.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                        active
                          ? 'bg-cyan-400/35 border border-cyan-300 text-white'
                          : 'border border-white/10 bg-white/5 text-white/70 hover:text-white hover:bg-white/15'
                      }`}
                    >
                      {short}
                    </button>
                  );
                })}
              </div>
              {graphicsQuality === 'auto' && resolvedGraphicsQuality && (
                <div className="mt-1 text-[9.5px] text-white/45 font-display">
                  Automático usando: {GRAPHICS_QUALITY_PRESETS[resolvedGraphicsQuality].label}
                </div>
              )}
            </div>
            <div role="group" aria-label="Controle na tela">
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-white/70 mb-1">
                Controle na Tela
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    ['arrows', 'Setas'],
                    ['wheel', 'Volante'],
                    ['slider', 'Barra'],
                    ['gyro', 'Giro'],
                  ] as const
                ).map(([mode, label]) => {
                  const active = steeringMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChangeSteeringMode(mode)}
                      aria-pressed={active}
                      className={`h-7 rounded-lg font-display text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                        active
                          ? 'bg-cyan-400/35 border border-cyan-300 text-white'
                          : 'border border-white/10 bg-white/5 text-white/70 hover:text-white hover:bg-white/15'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div role="group" aria-label="Modo de condução">
              <div className="text-[10px] font-display font-bold uppercase tracking-wider text-white/70 mb-1">
                Modo de Condução (M)
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['normal', 'sport', 'drift'] as const).map((mode) => {
                  const active = driveMode === mode;
                  const label = mode === 'normal' ? 'Normal' : mode === 'sport' ? 'Sport' : 'Drift';
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChangeDriveMode(mode)}
                      aria-pressed={active}
                      className={`h-7 rounded-lg font-display text-[10.5px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                        active
                          ? 'bg-white/30 border border-white text-white'
                          : 'border border-white/10 bg-white/5 text-white/70 hover:text-white hover:bg-white/15'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
