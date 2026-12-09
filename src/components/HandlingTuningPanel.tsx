import React from 'react';
import { Gauge, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  type CarHandlingTuning,
  DEFAULT_HANDLING_TUNING,
  type DriveMode,
  type TransmissionMode,
} from '../engine/carMechanics';

interface SliderDef {
  key: keyof CarHandlingTuning;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format?: (value: number) => string;
}

interface SectionDef {
  id: string;
  title: string;
  items: SliderDef[];
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

const HANDLING_SECTIONS: SectionDef[] = [
  {
    id: 'steering',
    title: 'Direção',
    items: [
      {
        key: 'steerAngleScale',
        label: 'Ângulo de Esterço',
        hint: 'Quanto as rodas dianteiras viram nas curvas.',
        min: 0.6,
        max: 1.45,
        step: 0.05,
        format: pct,
      },
      {
        key: 'steerSpeedScale',
        label: 'Velocidade de Resposta',
        hint: 'Rapidez com que a direção vira e retorna ao centro.',
        min: 0.5,
        max: 1.8,
        step: 0.05,
        format: pct,
      },
      {
        key: 'highSpeedSteerAuthority',
        label: 'Direção em Alta Velocidade',
        hint: 'Autoridade do volante quando o carro está rápido.',
        min: 0.4,
        max: 1.5,
        step: 0.05,
        format: pct,
      },
      {
        key: 'steerLinearity',
        label: 'Linearidade do Volante',
        hint: 'Menor suaviza o centro; 100% deixa a curva totalmente linear.',
        min: 0.1,
        max: 1.0,
        step: 0.02,
        format: pct,
      },
      {
        key: 'counterSteerAssist',
        label: 'Assistência de Contra-Esterço',
        hint: 'Ajuda automática para segurar e alinhar o carro no drift.',
        min: 0.0,
        max: 1.5,
        step: 0.05,
        format: pct,
      },
    ],
  },
  {
    id: 'grip',
    title: 'Aderência e Drift',
    items: [
      {
        key: 'lateralGripScale',
        label: 'Aderência Lateral dos Pneus',
        hint: 'Força dos pneus para segurar o carro sem escorregar.',
        min: 0.55,
        max: 1.5,
        step: 0.05,
        format: pct,
      },
      {
        key: 'driftSlideScale',
        label: 'Tendência a Derrapar',
        hint: 'Facilidade de soltar a traseira no acelerador e nas trocas rápidas.',
        min: 0.4,
        max: 1.7,
        step: 0.05,
        format: pct,
      },
      {
        key: 'maxDriftAngleScale',
        label: 'Ângulo Máximo de Drift',
        hint: 'Limite de quanto o carro pode atravessar na derrapagem.',
        min: 0.6,
        max: 1.8,
        step: 0.05,
        format: pct,
      },
      {
        key: 'stabilityControl',
        label: 'Controle de Estabilidade',
        hint: 'Proteção eletrônica que evita que o carro rode.',
        min: 0.0,
        max: 1.5,
        step: 0.05,
        format: pct,
      },
      {
        key: 'handbrakePowerScale',
        label: 'Força do Freio de Mão',
        hint: 'Agressividade ao puxar o drift (Espaço).',
        min: 0.5,
        max: 1.6,
        step: 0.05,
        format: pct,
      },
      {
        key: 'offRoadGripScale',
        label: 'Tração Fora da Pista',
        hint: 'Aderência na grama, terra e zebras.',
        min: 0.5,
        max: 1.3,
        step: 0.05,
        format: pct,
      },
    ],
  },
  {
    id: 'powertrain',
    title: 'Motor, Freios e Nitro',
    items: [
      {
        key: 'engineTorqueScale',
        label: 'Força do Motor (Torque)',
        hint: 'Impulso de aceleração em todas as marchas.',
        min: 0.6,
        max: 1.6,
        step: 0.05,
        format: pct,
      },
      {
        key: 'topSpeedScale',
        label: 'Velocidade Máxima',
        hint: 'Alongamento das marchas e velocidade final.',
        min: 0.7,
        max: 1.4,
        step: 0.05,
        format: pct,
      },
      {
        key: 'launchWheelspinScale',
        label: 'Patinação na Largada',
        hint: 'Destracionamento traseiro em 1ª e 2ª marcha.',
        min: 0.0,
        max: 1.6,
        step: 0.05,
        format: pct,
      },
      {
        key: 'brakeForceScale',
        label: 'Potência dos Freios',
        hint: 'Força e resposta da frenagem.',
        min: 0.6,
        max: 1.6,
        step: 0.05,
        format: pct,
      },
      {
        key: 'trailBrakeTurnIn',
        label: 'Entrada de Curva no Freio',
        hint: 'Mordida dianteira ao frear entrando na curva.',
        min: 0.0,
        max: 1.8,
        step: 0.05,
        format: pct,
      },
      {
        key: 'nitroPowerScale',
        label: 'Potência do Nitro',
        hint: 'Aceleração e ganho de final ao usar o Nitro.',
        min: 0.5,
        max: 1.8,
        step: 0.05,
        format: pct,
      },
    ],
  },
  {
    id: 'suspension',
    title: 'Suspensão e Peso',
    items: [
      {
        key: 'suspensionStiffnessScale',
        label: 'Rigidez da Suspensão',
        hint: 'Mais rígida reduz rolagem lateral e mergulho.',
        min: 0.5,
        max: 1.8,
        step: 0.05,
        format: pct,
      },
      {
        key: 'weightTransferScale',
        label: 'Transferência de Peso',
        hint: 'Quanto o peso desloca entre dianteira e traseira.',
        min: 0.4,
        max: 1.6,
        step: 0.05,
        format: pct,
      },
    ],
  },
];

interface HandlingTuningPanelProps {
  tuning: CarHandlingTuning;
  driveMode: DriveMode;
  transmissionMode: TransmissionMode;
  onChangeTuning: (patch: Partial<CarHandlingTuning>) => void;
  onResetTuning: () => void;
  onChangeDriveMode: (mode: DriveMode) => void;
  onChangeTransmissionMode: (mode: TransmissionMode) => void;
  onClose: () => void;
}

export function HandlingTuningPanel({
  tuning,
  driveMode,
  transmissionMode,
  onChangeTuning,
  onResetTuning,
  onChangeDriveMode,
  onChangeTransmissionMode,
  onClose,
}: HandlingTuningPanelProps) {
  const isModified = (Object.keys(DEFAULT_HANDLING_TUNING) as Array<keyof CarHandlingTuning>).some(
    (k) => Math.abs(tuning[k] - DEFAULT_HANDLING_TUNING[k]) > 0.001,
  );

  return (
    <aside
      aria-label="Configurações de dirigibilidade"
      className="fixed right-3 top-14 sm:right-5 sm:top-16 z-30 w-[min(88vw,310px)] max-h-[min(68vh,470px)] flex flex-col rounded-xl border border-white/20 bg-[#0b0f17]/88 backdrop-blur-xl shadow-[0_18px_48px_rgba(0,0,0,0.72)] text-white overflow-hidden"
    >
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-white/12 bg-white/[0.04]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/20 border border-cyan-300/40 flex items-center justify-center text-cyan-300 shrink-0">
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-xs sm:text-sm font-bold tracking-wider uppercase text-white leading-tight truncate">
              Dirigibilidade
            </h2>
            <p className="text-[10px] text-zinc-400 leading-tight">
              Ajuste ao vivo · Atalho <span className="font-mono font-semibold text-cyan-300">E</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onResetTuning}
            disabled={!isModified}
            title="Restaurar todos os valores padrão"
            className={`h-7 px-2 rounded-lg border text-[10.5px] font-semibold tracking-wide flex items-center gap-1 transition-colors whitespace-nowrap ${
              isModified
                ? 'border-amber-300/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 cursor-pointer'
                : 'border-white/10 bg-white/5 text-zinc-500 cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3 h-3" />
            <span>Padrão</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar dirigibilidade"
            title="Fechar (E)"
            className="w-7 h-7 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 flex items-center justify-center text-zinc-200 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-3">
        <section className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-display font-bold uppercase tracking-widest text-cyan-300/90">
            <Gauge className="w-3 h-3" />
            <span>Modo e Câmbio</span>
          </div>

          <div className="grid grid-cols-3 gap-1 bg-black/40 p-1 rounded-lg border border-white/10">
            {(['normal', 'sport', 'drift'] as const).map((mode) => {
              const active = driveMode === mode;
              const label = mode === 'normal' ? 'Normal' : mode === 'sport' ? 'Sport' : 'Drift';
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeDriveMode(mode)}
                  className={`h-7 rounded-md font-display text-[11px] font-bold tracking-wider uppercase transition-all cursor-pointer ${
                    active
                      ? mode === 'drift'
                        ? 'bg-amber-500/30 border border-amber-300/70 text-amber-100 shadow-[0_0_10px_rgba(245,158,11,0.3)]'
                        : mode === 'sport'
                          ? 'bg-red-500/30 border border-red-300/70 text-red-100 shadow-[0_0_10px_rgba(239,68,68,0.3)]'
                          : 'bg-cyan-500/30 border border-cyan-300/70 text-cyan-100 shadow-[0_0_10px_rgba(34,211,238,0.3)]'
                      : 'border border-transparent text-zinc-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-1 bg-black/40 p-1 rounded-lg border border-white/10">
            {(['auto', 'manual'] as const).map((tx) => {
              const active = transmissionMode === tx;
              const label = tx === 'auto' ? 'Câmbio Automático' : 'Manual (Q / F)';
              return (
                <button
                  key={tx}
                  type="button"
                  onClick={() => onChangeTransmissionMode(tx)}
                  className={`h-7 px-1.5 rounded-md text-[10.5px] font-semibold tracking-wide transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white/20 border border-white/45 text-white'
                      : 'border border-transparent text-zinc-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </section>

        {HANDLING_SECTIONS.map((section) => (
          <section key={section.id} className="space-y-2 pt-2 border-t border-white/10">
            <h3 className="font-display text-[10.5px] font-bold uppercase tracking-widest text-cyan-300/90">
              {section.title}
            </h3>

            <div className="space-y-2">
              {section.items.map((item) => {
                const value = tuning[item.key];
                const defaultVal = DEFAULT_HANDLING_TUNING[item.key];
                const changed = Math.abs(value - defaultVal) > 0.001;
                const displayVal = item.format ? item.format(value) : pct(value);

                return (
                  <div
                    key={item.key}
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`tune-${item.key}`}
                        className="text-[11px] font-semibold text-zinc-100 leading-tight"
                      >
                        {item.label}
                      </label>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {changed && (
                          <button
                            type="button"
                            onClick={() => onChangeTuning({ [item.key]: defaultVal })}
                            title="Voltar este item ao padrão"
                            className="text-[9.5px] text-amber-300/90 hover:text-amber-200 underline underline-offset-2 cursor-pointer"
                          >
                            padrão
                          </button>
                        )}
                        <span
                          className={`font-display text-[11px] font-bold tabular-nums whitespace-nowrap ${
                            changed ? 'text-cyan-300' : 'text-zinc-200'
                          }`}
                        >
                          {displayVal}
                        </span>
                      </div>
                    </div>

                    <input
                      id={`tune-${item.key}`}
                      type="range"
                      min={item.min}
                      max={item.max}
                      step={item.step}
                      value={value}
                      onChange={(e) => {
                        const parsed = Number.parseFloat(e.target.value);
                        if (Number.isFinite(parsed)) {
                          onChangeTuning({ [item.key]: parsed });
                        }
                      }}
                      onPointerUp={(e) => e.currentTarget.blur()}
                      onKeyDown={(e) => {
                        if (
                          e.code === 'ArrowUp' ||
                          e.code === 'ArrowDown' ||
                          e.code === 'ArrowLeft' ||
                          e.code === 'ArrowRight' ||
                          e.code === 'Space'
                        ) {
                          e.preventDefault();
                        }
                      }}
                      className="w-full h-1.5 rounded-lg appearance-none bg-white/15 accent-cyan-400 cursor-pointer"
                    />

                    <p className="text-[10px] text-zinc-400 leading-snug">{item.hint}</p>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </aside>
  );
}
