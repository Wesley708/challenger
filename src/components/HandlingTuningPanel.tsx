import React, { useRef, useState } from 'react';
import { Copy, Gauge, Check, RotateCcw, SlidersHorizontal, Sparkles, X, Move } from 'lucide-react';
import {
  type CarHandlingTuning,
  DEFAULT_HANDLING_TUNING,
  type DriveMode,
  type SteeringControlMode,
  type TransmissionMode,
} from '../engine/vehicles/carMechanics';
import { OFFICIAL_HANDLING_PRESETS, OfficialHandlingPreset } from '../engine/physics/handlingPresets';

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
  steeringMode: SteeringControlMode;
  onChangeTuning: (patch: Partial<CarHandlingTuning>) => void;
  onResetTuning: () => void;
  onChangeDriveMode: (mode: DriveMode) => void;
  onChangeTransmissionMode: (mode: TransmissionMode) => void;
  onChangeSteeringMode: (mode: SteeringControlMode) => void;
  onClose: () => void;
}

export function HandlingTuningPanel({
  tuning,
  driveMode,
  transmissionMode,
  steeringMode,
  onChangeTuning,
  onResetTuning,
  onChangeDriveMode,
  onChangeTransmissionMode,
  onChangeSteeringMode,
  onClose,
}: HandlingTuningPanelProps) {
  const [copiedCode, setCopiedCode] = useState(false);

  const initialW = Math.min(345, Math.max(280, window.innerWidth - 20));
  const initialH = Math.min(560, Math.max(300, window.innerHeight - 90));
  const initialX = Math.max(10, Math.min(window.innerWidth - initialW - 16, window.innerWidth - 370));
  const initialY = Math.max(10, Math.min(window.innerHeight - initialH - 16, 70));

  // Position and resizing state
  const [pos, setPos] = useState({ x: initialX, y: initialY });
  const [size, setSize] = useState({ w: initialW, h: initialH });
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });
  const resizeStartRef = useRef({ x: 0, y: 0, w: initialW, h: initialH });

  const tuningKeys = Object.keys(DEFAULT_HANDLING_TUNING) as Array<keyof CarHandlingTuning>;
  const isModified = tuningKeys.some(
    (k) => Math.abs(tuning[k] - DEFAULT_HANDLING_TUNING[k]) > 0.001,
  );
  const activePresetId =
    OFFICIAL_HANDLING_PRESETS.find((preset) =>
      tuningKeys.every((k) => Math.abs(tuning[k] - preset.tuning[k]) <= 0.001),
    )?.id ?? null;

  const handleSelectPreset = (preset: OfficialHandlingPreset) => {
    onChangeTuning(preset.tuning);
  };

  const handleCopyCodeSnippet = () => {
    const formattedCode = `  {
    id: 'custom_mode_${Date.now()}',
    name: 'Meu Modo Personalizado',
    description: 'Modo customizado criado pelo jogador.',
    tuning: ${JSON.stringify(tuning, null, 4)},
  },`;
    void navigator.clipboard.writeText(formattedCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  const handlePointerDownDrag = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input')) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, posX: pos.x, posY: pos.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMoveDrag = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPos({
      x: Math.max(10, Math.min(window.innerWidth - 120, dragStartRef.current.posX + dx)),
      y: Math.max(10, Math.min(window.innerHeight - 120, dragStartRef.current.posY + dy)),
    });
  };

  const handlePointerUpDrag = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handlePointerDownResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    setIsResizing(true);
    resizeStartRef.current = { x: e.clientX, y: e.clientY, w: size.w, h: size.h };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMoveResize = (e: React.PointerEvent) => {
    if (!isResizing) return;
    const dx = e.clientX - resizeStartRef.current.x;
    const dy = e.clientY - resizeStartRef.current.y;
    setSize({
      w: Math.max(280, Math.min(window.innerWidth - 40, resizeStartRef.current.w + dx)),
      h: Math.max(300, Math.min(window.innerHeight - 80, resizeStartRef.current.h + dy)),
    });
  };

  const handlePointerUpResize = (e: React.PointerEvent) => {
    if (!isResizing) return;
    setIsResizing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <aside
      aria-label="Configurações de dirigibilidade"
      className="fixed z-30 flex flex-col rounded-2xl border border-white/35 bg-[#121622]/75 backdrop-blur-xl shadow-[0_16px_40px_rgba(0,0,0,0.65)] text-white overflow-hidden select-none"
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.w}px`,
        height: `${size.h}px`,
      }}
    >
      <header
        onPointerDown={handlePointerDownDrag}
        onPointerMove={handlePointerMoveDrag}
        onPointerUp={handlePointerUpDrag}
        className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/20 bg-white/[0.08] cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-xl bg-white/15 border border-white/30 flex items-center justify-center text-white shrink-0 shadow-[0_0_12px_rgba(255,255,255,0.25)]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-xs sm:text-sm font-bold tracking-wider uppercase text-white leading-tight truncate">
                Dirigibilidade & Modos
              </h2>
              <Move className="w-3 h-3 text-white/60" />
            </div>
            <p className="text-[10px] text-white/70 leading-tight font-mono">
              10 Modos Oficiais · Arraste para mover
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onResetTuning}
            disabled={!isModified}
            title="Restaurar todos os valores padrão"
            className={`h-7 px-2.5 rounded-xl border text-[10.5px] font-semibold tracking-wide flex items-center gap-1 transition-colors whitespace-nowrap ${
              isModified
                ? 'border-amber-300/60 bg-amber-500/25 text-amber-100 hover:bg-amber-500/35 cursor-pointer shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                : 'border-white/10 bg-white/5 text-white/40 cursor-not-allowed'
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
            className="w-7 h-7 rounded-xl border border-white/30 bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors cursor-pointer shadow-[0_0_10px_rgba(255,255,255,0.2)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3.5 custom-scrollbar">
        <section className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-display font-bold uppercase tracking-widest text-white/90">
            <div className="flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-amber-300" />
              <span>10 Modos de Direção Oficiais</span>
            </div>
            <button
              type="button"
              onClick={handleCopyCodeSnippet}
              title="Copiar configuração atual em formato de código para enviar ao desenvolvedor"
              className="flex items-center gap-1 text-[9.5px] text-white bg-white/15 border border-white/30 px-2 py-0.5 rounded-lg hover:bg-white/25 transition-colors cursor-pointer shadow-[0_0_10px_rgba(255,255,255,0.2)]"
            >
              {copiedCode ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
              <span>{copiedCode ? 'Copiado p/ Enviar!' : 'Mandar p/ IA'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto pr-1 bg-black/35 p-1.5 rounded-xl border border-white/15 shadow-inner">
            {OFFICIAL_HANDLING_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-white/25 border-white text-white shadow-[0_0_15px_rgba(255,255,255,0.35)]'
                      : 'bg-white/[0.04] border-white/10 text-white/75 hover:bg-white/[0.1] hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display text-[11px] font-bold tracking-wide uppercase text-white">
                      {preset.name}
                    </span>
                    {active && <span className="text-[9px] font-mono text-white bg-white/25 px-1.5 py-0.5 rounded border border-white/50">ATIVO</span>}
                  </div>
                  <p className="text-[10px] text-white/60 leading-snug line-clamp-1">{preset.description}</p>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-1.5 pt-1 border-t border-white/15">
          <div className="flex items-center gap-1.5 text-[10px] font-display font-bold uppercase tracking-widest text-white/90">
            <Gauge className="w-3 h-3" />
            <span>Modo Base e Câmbio</span>
          </div>

          <div className="grid grid-cols-3 gap-1 bg-black/35 p-1 rounded-xl border border-white/15">
            {(['normal', 'sport', 'drift'] as const).map((mode) => {
              const active = driveMode === mode;
              const label = mode === 'normal' ? 'Normal' : mode === 'sport' ? 'Sport' : 'Drift';
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeDriveMode(mode)}
                  className={`h-7 rounded-lg font-display text-[11px] font-bold tracking-wider uppercase transition-all cursor-pointer ${
                    active
                      ? 'bg-white/30 border border-white text-white shadow-[0_0_12px_rgba(255,255,255,0.35)]'
                      : 'border border-transparent text-white/60 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-1 bg-black/35 p-1 rounded-xl border border-white/15">
            {(['auto', 'manual'] as const).map((tx) => {
              const active = transmissionMode === tx;
              const label = tx === 'auto' ? 'Câmbio Automático' : 'Manual (Z / F)';
              return (
                <button
                  key={tx}
                  type="button"
                  onClick={() => onChangeTransmissionMode(tx)}
                  className={`h-7 px-1.5 rounded-lg text-[10.5px] font-semibold tracking-wide transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white/35 border border-white text-white'
                      : 'border border-transparent text-white/60 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="pt-0.5 space-y-1">
            <div className="text-[9.5px] font-display font-semibold uppercase tracking-wider text-white/70">
              Controle na Tela
            </div>
            <div className="grid grid-cols-4 gap-1 bg-black/35 p-1 rounded-xl border border-white/15">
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
                    className={`h-7 px-1 rounded-lg text-[10px] font-semibold tracking-wide transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-cyan-400/30 border border-cyan-300 text-white shadow-[0_0_10px_rgba(34,211,238,0.3)]'
                        : 'border border-transparent text-white/60 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {HANDLING_SECTIONS.map((section) => (
          <section key={section.id} className="space-y-2 pt-2 border-t border-white/15">
            <h3 className="font-display text-[10.5px] font-bold uppercase tracking-widest text-white/90">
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
                    className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 space-y-1.5 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`tune-${item.key}`}
                        className="text-[11px] font-semibold text-white leading-tight"
                      >
                        {item.label}
                      </label>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {changed && (
                          <button
                            type="button"
                            onClick={() => onChangeTuning({ [item.key]: defaultVal })}
                            title="Voltar este item ao padrão"
                            className="text-[9.5px] text-amber-300 hover:text-amber-200 underline underline-offset-2 cursor-pointer"
                          >
                            padrão
                          </button>
                        )}
                        <span
                          className={`font-display text-[11px] font-bold tabular-nums whitespace-nowrap ${
                            changed ? 'text-amber-300' : 'text-white'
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
                      className="w-full h-1.5 rounded-lg appearance-none bg-white/20 accent-white cursor-pointer border border-white/30"
                    />

                    <p className="text-[10px] text-white/60 leading-snug">{item.hint}</p>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {/* Resize Handle */}
      <div
        onPointerDown={handlePointerDownResize}
        onPointerMove={handlePointerMoveResize}
        onPointerUp={handlePointerUpResize}
        className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize flex items-end justify-end p-1 text-white/60 hover:text-white"
        title="Arraste para redimensionar"
      >
        <div className="w-2 h-2 border-r-2 border-b-2 border-white/80" />
      </div>
    </aside>
  );
}
