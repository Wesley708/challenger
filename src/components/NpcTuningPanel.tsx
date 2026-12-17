import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Move,
  RotateCcw,
  RefreshCw,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { DriveMode } from '../engine/vehicles/carMechanics';
import {
  DEFAULT_NPC_TUNING,
  type NpcIndividualTuning,
  type NpcTuningConfig,
} from '../engine/race/npcRacers';
import {
  isNpcPresetActive,
  OFFICIAL_NPC_PRESETS,
  type OfficialNpcPreset,
} from '../engine/race/npcPresets';

type NumericNpcKey = {
  [K in keyof NpcTuningConfig]: NpcTuningConfig[K] extends number ? K : never;
}[keyof NpcTuningConfig];

interface NpcSliderDef {
  key: NumericNpcKey;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format?: (value: number) => string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

const ENGINE_SLIDERS: NpcSliderDef[] = [
  {
    key: 'topSpeedScale',
    label: 'Velocidade Máxima Global',
    hint: 'Multiplica o limite final de velocidade de todos os rivais.',
    min: 0.45,
    max: 1.5,
    step: 0.02,
    format: pct,
  },
  {
    key: 'accelerationScale',
    label: 'Torque / Aceleração',
    hint: 'Força de arrancada e retomada de marcha dos NPCs.',
    min: 0.45,
    max: 1.65,
    step: 0.05,
    format: pct,
  },
  {
    key: 'throttleLimit',
    label: 'Limite do Pedal de Acelerador',
    hint: 'Teto do acelerador da IA. Abaixo de 85% o nitro deixa de ser acionado nas retas.',
    min: 0.35,
    max: 1.0,
    step: 0.02,
    format: pct,
  },
  {
    key: 'rubberBandStrength',
    label: 'Catch-Up (Recuperação atrás)',
    hint: 'Quanto os NPCs ganham ritmo extra quando ficam atrás de você.',
    min: 0.0,
    max: 2.0,
    step: 0.05,
    format: pct,
  },
  {
    key: 'slowdownWhenAhead',
    label: 'Alívio na Liderança',
    hint: 'Alivia o ritmo dos NPCs quando ELES abrem vantagem sobre você, mantendo a disputa próxima.',
    min: 0.0,
    max: 1.0,
    step: 0.05,
    format: pct,
  },
  {
    key: 'slipstreamBoostScale',
    label: 'Força do Vácuo (Slipstream)',
    hint: 'Ganho extra de velocidade dos NPCs quando pegam vácuo.',
    min: 0.0,
    max: 2.0,
    step: 0.05,
    format: pct,
  },
];

const PHYSICS_SLIDERS: NpcSliderDef[] = [
  {
    key: 'cornerSkillScale',
    label: 'Habilidade em Curva',
    hint: 'Velocidade alvo nas curvas; combina com a aderência lateral (raiz do produto).',
    min: 0.55,
    max: 1.45,
    step: 0.02,
    format: pct,
  },
  {
    key: 'lateralGripScale',
    label: 'Aderência Lateral dos Pneus',
    hint: 'Quanto os pneus seguram na pista antes de escorregar.',
    min: 0.5,
    max: 1.6,
    step: 0.05,
    format: pct,
  },
  {
    key: 'driftTendencyScale',
    label: 'Tendência a Derrapar',
    hint: 'Soltura da traseira em aceleração e trocas de direção.',
    min: 0.2,
    max: 1.8,
    step: 0.05,
    format: pct,
  },
  {
    key: 'brakeForceScale',
    label: 'Potência de Frenagem',
    hint: 'Força dos freios e da desaceleração planejada antes das curvas.',
    min: 0.55,
    max: 1.6,
    step: 0.05,
    format: pct,
  },
  {
    key: 'brakeMarginScale',
    label: 'Antecipação de Freada',
    hint: 'Menor aproveita mais o freio (mais tarde/arriscado); maior antecipa a freada e poupa erro.',
    min: 0.45,
    max: 1.85,
    step: 0.05,
    format: pct,
  },
  {
    key: 'steerResponseScale',
    label: 'Velocidade do Volante',
    hint: 'Rapidez de esterço e reação da direção da IA.',
    min: 0.5,
    max: 1.7,
    step: 0.05,
    format: pct,
  },
  {
    key: 'racingLineAdherence',
    label: 'Aderência ao Traçado Ideal',
    hint: '0% mantém a faixa; 100%+ cola no traçado de corrida (desloca o ponto de mira).',
    min: 0.0,
    max: 1.25,
    step: 0.05,
    format: pct,
  },
  {
    key: 'tractionControlAssist',
    label: 'Controle de Tração na Saída',
    hint: 'Estabilidade e correção de derrapagem; baixo solta a traseira e reduz o controle de patinagem na largada.',
    min: 0.0,
    max: 1.6,
    step: 0.05,
    format: pct,
  },
];

const AI_SLIDERS: NpcSliderDef[] = [
  {
    key: 'aggressionScale',
    label: 'Agressividade em Ultrapassagens',
    hint: 'Disposição para tentar passar, inclusive em curvas.',
    min: 0.0,
    max: 1.6,
    step: 0.05,
    format: pct,
  },
  {
    key: 'defensivenessScale',
    label: 'Defesa de Posição',
    hint: 'Quanto os NPCs fecham a parte de dentro quando você encosta.',
    min: 0.0,
    max: 1.6,
    step: 0.05,
    format: pct,
  },
  {
    key: 'overtakeGapMinScale',
    label: 'Espaço Mínimo de Brecha',
    hint: 'Menor faz passagens raspando; maior exige corredor bem largo.',
    min: 0.55,
    max: 1.6,
    step: 0.05,
    format: pct,
  },
  {
    key: 'avoidanceStrength',
    label: 'Desvio Lateral de Tráfego',
    hint: 'Força com que desviam de outros carros e do jogador.',
    min: 0.0,
    max: 1.6,
    step: 0.05,
    format: pct,
  },
  {
    key: 'errorRateScale',
    label: 'Frequência de Erros de Freada',
    hint: '0% deixa perfeito; maior gera freadas longas, saídas largas e perda de traseira sob pressão.',
    min: 0.0,
    max: 3.0,
    step: 0.1,
    format: pct,
  },
  {
    key: 'stuckRecoverySpeed',
    label: 'Velocidade de Recuperação / Ré',
    hint: 'Rapidez para detectar batida travada e engatar a ré.',
    min: 0.3,
    max: 2.2,
    step: 0.1,
    format: pct,
  },
];

const COLOR_SWATCHES = [
  '#f97316',
  '#a855f7',
  '#84cc16',
  '#3b82f6',
  '#ef4444',
  '#facc15',
  '#06b6d4',
  '#f4f4f5',
];

type NpcPanelTab = 'geral' | 'motor' | 'ia' | 'pilotos';

interface NpcTuningPanelProps {
  tuning: NpcTuningConfig;
  initialOffsetLeft?: boolean;
  onChangeTuning: (patch: Partial<NpcTuningConfig>) => void;
  onResetTuning: () => void;
  onRespawnNpcs: () => void;
  onClose: () => void;
}

export function NpcTuningPanel({
  tuning,
  initialOffsetLeft = false,
  onChangeTuning,
  onResetTuning,
  onRespawnNpcs,
  onClose,
}: NpcTuningPanelProps) {
  const [activeTab, setActiveTab] = useState<NpcPanelTab>('geral');
  const [selectedPilotId, setSelectedPilotId] = useState<number>(1);
  const [copiedCode, setCopiedCode] = useState(false);

  const defaultW = 380;
  const defaultH = 575;
  const [pos, setPos] = useState(() => {
    const rightSlot = Math.max(12, window.innerWidth - defaultW - 24);
    const leftOffsetSlot = Math.max(12, window.innerWidth - defaultW - 390);
    return {
      x: initialOffsetLeft ? leftOffsetSlot : rightSlot,
      y: 70,
    };
  });
  const [size, setSize] = useState({ w: defaultW, h: defaultH });
  const [isDragging, setIsDragging] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, posX: 0, posY: 0 });
  const resizeStartRef = useRef({ x: 0, y: 0, w: defaultW, h: defaultH });

  const isModified =
    JSON.stringify(tuning) !== JSON.stringify(DEFAULT_NPC_TUNING);

  // Derivado do estado real: some sozinho quando algum slider é mexido à mão.
  const activePreset = OFFICIAL_NPC_PRESETS.find((preset) =>
    isNpcPresetActive(preset, tuning),
  );

  const handleSelectPreset = (preset: OfficialNpcPreset) => {
    onChangeTuning(preset.patch);
  };

  const handleUpdatePilot = (
    pilotId: number,
    patch: Partial<NpcIndividualTuning>,
  ) => {
    const curr = tuning.perNpc[pilotId] ?? DEFAULT_NPC_TUNING.perNpc[pilotId];
    onChangeTuning({
      perNpc: {
        ...tuning.perNpc,
        [pilotId]: { ...curr, ...patch },
      },
    });
  };

  const handleResetPilot = (pilotId: number) => {
    const def = DEFAULT_NPC_TUNING.perNpc[pilotId];
    onChangeTuning({
      perNpc: {
        ...tuning.perNpc,
        [pilotId]: { ...def },
      },
    });
  };

  const handleCopyCodeSnippet = () => {
    const formattedCode = `  {
    id: 'custom_npc_${Date.now()}',
    name: 'Preset NPC Personalizado',
    description: 'Configuração personalizada dos rivais.',
    patch: ${JSON.stringify(tuning, null, 4)},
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
      w: Math.max(290, Math.min(window.innerWidth - 40, resizeStartRef.current.w + dx)),
      h: Math.max(320, Math.min(window.innerHeight - 80, resizeStartRef.current.h + dy)),
    });
  };

  const handlePointerUpResize = (e: React.PointerEvent) => {
    if (!isResizing) return;
    setIsResizing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const renderSliderCard = (item: NpcSliderDef) => {
    const value = tuning[item.key];
    const defaultVal = DEFAULT_NPC_TUNING[item.key];
    const changed = Math.abs(value - defaultVal) > 0.001;
    const displayVal = item.format ? item.format(value) : pct(value);

    return (
      <div
        key={item.key}
        className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 space-y-1.5 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`npc-tune-${item.key}`}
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
          id={`npc-tune-${item.key}`}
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
  };

  const pilotIds = [1, 2, 3, 4] as const;
  const activePilot =
    tuning.perNpc[selectedPilotId] ?? DEFAULT_NPC_TUNING.perNpc[selectedPilotId];
  const defaultPilot = DEFAULT_NPC_TUNING.perNpc[selectedPilotId];
  const pilotModified =
    JSON.stringify(activePilot) !== JSON.stringify(defaultPilot);

  const blockSliderKeys = (e: React.KeyboardEvent) => {
    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }
  };

  return (
    <aside
      aria-label="Configurações dos NPCs"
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
            <Users className="w-3.5 h-3.5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-xs sm:text-sm font-bold tracking-wider uppercase text-white leading-tight truncate">
                NPCs & Rivais
              </h2>
              <Move className="w-3 h-3 text-white/60 shrink-0" />
            </div>
            <p className="text-[10px] text-white/70 leading-tight font-mono truncate">
              Ajuste em tempo real · Arraste para mover
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRespawnNpcs}
            title="Reposicionar todos os NPCs no grid de largada"
            className="h-7 px-2 rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 text-[10.5px] font-semibold text-white flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Grid</span>
          </button>

          <button
            type="button"
            onClick={onResetTuning}
            disabled={!isModified}
            title="Restaurar padrão de todos os NPCs"
            className={`h-7 px-2 rounded-xl border text-[10.5px] font-semibold tracking-wide flex items-center gap-1 transition-colors whitespace-nowrap ${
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
            aria-label="Fechar menu de NPCs"
            title="Fechar (Esc)"
            className="w-7 h-7 rounded-xl border border-white/30 bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors cursor-pointer shadow-[0_0_10px_rgba(255,255,255,0.2)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <nav
        aria-label="Seções de configuração dos NPCs"
        className="shrink-0 grid grid-cols-4 gap-1 px-3 py-2 border-b border-white/15 bg-black/25"
      >
        {(
          [
            { id: 'geral', label: 'Geral' },
            { id: 'motor', label: 'Motor/Física' },
            { id: 'ia', label: 'IA/Curvas' },
            { id: 'pilotos', label: 'Pilotos' },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-7 px-1.5 rounded-lg font-display text-[10.5px] font-bold tracking-wide uppercase transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-white/30 border border-white text-white shadow-[0_0_10px_rgba(255,255,255,0.3)]'
                  : 'border border-transparent text-white/65 hover:text-white hover:bg-white/10'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 custom-scrollbar">
        {activeTab === 'geral' && (
          <>
            <section className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-display font-bold uppercase tracking-widest text-white/90">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-amber-300" />
                  <span>Modos Prontos de NPC</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCodeSnippet}
                  title="Copiar configuração atual dos NPCs para compartilhar"
                  className="flex items-center gap-1 text-[9.5px] text-white bg-white/15 border border-white/30 px-2 py-0.5 rounded-lg hover:bg-white/25 transition-colors cursor-pointer"
                >
                  {copiedCode ? (
                    <Check className="w-3 h-3 text-emerald-300" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedCode ? 'Copiado!' : 'Mandar p/ IA'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[9.5px] font-mono uppercase tracking-wide text-white/60 whitespace-nowrap">
                  Escada · {OFFICIAL_NPC_PRESETS.length} modos
                </span>
                <span
                  title={activePreset ? `Preset ativo: ${activePreset.name}` : 'Ajustes manuais fora dos presets'}
                  className={`text-[9.5px] font-mono uppercase tracking-wide truncate max-w-[58%] ${
                    activePreset ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {activePreset ? `Ativo: ${activePreset.name}` : 'Personalizado'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-1.5 max-h-72 overflow-y-auto pr-1 bg-black/35 p-1.5 rounded-xl border border-white/15 shadow-inner custom-scrollbar">
                {OFFICIAL_NPC_PRESETS.map((preset) => {
                  const active = activePreset?.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectPreset(preset)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'bg-white/25 border-white text-white shadow-[0_0_14px_rgba(255,255,255,0.3)]'
                          : 'bg-white/[0.04] border-white/10 text-white/75 hover:bg-white/[0.1] hover:text-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-[11px] font-bold tracking-wide uppercase text-white">
                          {preset.name}
                        </span>
                        {active ? (
                          <span className="text-[9px] font-mono text-emerald-300 uppercase shrink-0">
                            ✓ Ativo
                          </span>
                        ) : (
                          preset.paceHint && (
                            <span className="text-[9px] font-mono text-white/55 whitespace-nowrap shrink-0">
                              {preset.paceHint}
                            </span>
                          )
                        )}
                      </div>
                      <p className="text-[10px] text-white/60 leading-snug line-clamp-2">
                        {preset.description}
                      </p>
                    </button>
                  );
                })}
              </div>
              <p className="text-[9.5px] text-white/50 leading-snug">
                Aplicar um preset reconfigura todos os ajustes globais e não apaga nomes, cores nem ajustes individuais da aba Pilotos.
              </p>
            </section>

            <section className="space-y-2 pt-2 border-t border-white/15">
              <h3 className="font-display text-[10.5px] font-bold uppercase tracking-widest text-white/90">
                Presença, Grid e Visual
              </h3>

              <div className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-white">
                    Rivais na Pista
                  </span>
                  <span className="font-display text-[11px] font-bold tabular-nums text-white">
                    {tuning.enabled ? `${tuning.activeCount} / 4` : 'Desligado'}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1 bg-black/35 p-1 rounded-xl border border-white/15">
                  {[0, 1, 2, 3, 4].map((cnt) => {
                    const active =
                      (cnt === 0 && (!tuning.enabled || tuning.activeCount === 0)) ||
                      (cnt > 0 && tuning.enabled && tuning.activeCount === cnt);
                    return (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() =>
                          onChangeTuning({
                            enabled: cnt > 0,
                            activeCount: cnt,
                          })
                        }
                        className={`h-7 rounded-lg font-display text-[11px] font-bold tabular-nums transition-all cursor-pointer ${
                          active
                            ? 'bg-white/30 border border-white text-white'
                            : 'border border-transparent text-white/60 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {cnt === 0 ? 'OFF' : cnt}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-white/15 bg-black/30 px-3 py-2 space-y-1.5">
                <div className="text-[11px] font-semibold text-white">
                  Modo Base da Física dos NPCs
                </div>
                <div className="grid grid-cols-3 gap-1 bg-black/35 p-1 rounded-xl border border-white/15">
                  {(['normal', 'sport', 'drift'] as const).map((mode: DriveMode) => {
                    const active = tuning.driveMode === mode;
                    const label =
                      mode === 'normal' ? 'Normal' : mode === 'sport' ? 'Sport' : 'Drift';
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onChangeTuning({ driveMode: mode })}
                        className={`h-7 rounded-lg font-display text-[11px] font-bold tracking-wider uppercase transition-all cursor-pointer ${
                          active
                            ? 'bg-white/30 border border-white text-white'
                            : 'border border-transparent text-white/60 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { key: 'headlightsOn', label: 'Faróis Acesos' },
                    { key: 'hazardsOn', label: 'Pisca-Alerta' },
                    { key: 'doorsOpen', label: 'Portas Abertas' },
                    { key: 'ignoreCountdown', label: 'Ignorar Largada' },
                  ] as const
                ).map((item) => {
                  const active = tuning[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="switch"
                      aria-checked={active}
                      onClick={() => onChangeTuning({ [item.key]: !active })}
                      className={`h-9 px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-between transition-all cursor-pointer ${
                        active
                          ? 'border-white/75 bg-white/25 text-white'
                          : 'border-white/15 bg-black/30 text-white/70 hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="font-mono text-[10px] uppercase shrink-0 ml-1">
                        {active ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {activeTab === 'motor' && (
          <>
            <section className="space-y-2">
              <h3 className="font-display text-[10.5px] font-bold uppercase tracking-widest text-white/90">
                Motor, Velocidade e Vácuo
              </h3>
              <div className="space-y-2">{ENGINE_SLIDERS.map(renderSliderCard)}</div>
            </section>

            <section className="space-y-2 pt-2 border-t border-white/15">
              <h3 className="font-display text-[10.5px] font-bold uppercase tracking-widest text-white/90">
                Pneus, Curvas e Freios
              </h3>
              <div className="space-y-2">
                {PHYSICS_SLIDERS.slice(0, 5).map(renderSliderCard)}
              </div>
            </section>
          </>
        )}

        {activeTab === 'ia' && (
          <>
            <section className="space-y-2">
              <h3 className="font-display text-[10.5px] font-bold uppercase tracking-widest text-white/90">
                Direção e Traçado
              </h3>
              <div className="space-y-2">
                {PHYSICS_SLIDERS.slice(5).map(renderSliderCard)}
              </div>
            </section>

            <section className="space-y-2 pt-2 border-t border-white/15">
              <h3 className="font-display text-[10.5px] font-bold uppercase tracking-widest text-white/90">
                Disputa, Erros e Recuperação
              </h3>
              <div className="space-y-2">{AI_SLIDERS.map(renderSliderCard)}</div>
            </section>
          </>
        )}

        {activeTab === 'pilotos' && (
          <section className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              {pilotIds.map((pid) => {
                const p = tuning.perNpc[pid] ?? DEFAULT_NPC_TUNING.perNpc[pid];
                const selected = selectedPilotId === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => setSelectedPilotId(pid)}
                    className={`px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                      selected
                        ? 'border-white bg-white/25 text-white shadow-[0_0_12px_rgba(255,255,255,0.25)]'
                        : 'border-white/15 bg-black/30 text-white/75 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-sm shrink-0 border border-white/40"
                      style={{ backgroundColor: p.cssHex }}
                    />
                    <span className="text-[11px] font-semibold truncate flex-1">
                      {p.name}
                    </span>
                    {!p.enabled && (
                      <span className="text-[9px] font-mono text-white/55 uppercase">
                        OFF
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-white/20 bg-black/35 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-[11px] font-bold uppercase tracking-wider text-white">
                  Piloto #{selectedPilotId}
                </span>
                <div className="flex items-center gap-2">
                  {pilotModified && (
                    <button
                      type="button"
                      onClick={() => handleResetPilot(selectedPilotId)}
                      className="text-[10px] text-amber-300 hover:text-amber-200 underline underline-offset-2 cursor-pointer"
                    >
                      Restaurar piloto
                    </button>
                  )}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={activePilot.enabled}
                    onClick={() =>
                      handleUpdatePilot(selectedPilotId, {
                        enabled: !activePilot.enabled,
                      })
                    }
                    className={`h-6 px-2.5 rounded-lg border text-[10px] font-bold uppercase cursor-pointer ${
                      activePilot.enabled
                        ? 'border-white/75 bg-white/25 text-white'
                        : 'border-white/20 bg-white/5 text-white/55'
                    }`}
                  >
                    {activePilot.enabled ? 'Ativo' : 'Desativado'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
                <input
                  type="text"
                  maxLength={22}
                  value={activePilot.name}
                  onChange={(e) =>
                    handleUpdatePilot(selectedPilotId, { name: e.target.value })
                  }
                  placeholder="Nome do piloto"
                  className="h-8 px-2.5 rounded-lg border border-white/25 bg-black/45 text-xs text-white focus:outline-none focus:border-white"
                />
                <input
                  type="color"
                  aria-label="Cor do carro"
                  value={activePilot.cssHex}
                  onChange={(e) =>
                    handleUpdatePilot(selectedPilotId, { cssHex: e.target.value })
                  }
                  className="w-9 h-8 rounded-lg border border-white/30 bg-transparent cursor-pointer p-0.5"
                />
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Cor ${hex}`}
                    onClick={() => handleUpdatePilot(selectedPilotId, { cssHex: hex })}
                    className={`w-5 h-5 rounded-md border transition-transform cursor-pointer ${
                      activePilot.cssHex.toLowerCase() === hex.toLowerCase()
                        ? 'border-white scale-110'
                        : 'border-white/30 hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>

              {(
                [
                  {
                    key: 'baseTopSpeedMs',
                    label: 'Velocidade Base',
                    min: 42,
                    max: 155,
                    step: 1,
                    fmt: (v: number) => `${Math.round(v * 3.6)} km/h`,
                  },
                  {
                    key: 'topSpeedScale',
                    label: 'Multiplicador de Final',
                    min: 0.5,
                    max: 1.5,
                    step: 0.02,
                    fmt: pct,
                  },
                  {
                    key: 'accelerationScale',
                    label: 'Multiplicador de Torque',
                    min: 0.5,
                    max: 1.6,
                    step: 0.05,
                    fmt: pct,
                  },
                  {
                    key: 'cornerSkill',
                    label: 'Ritmo de Curva',
                    min: 0.7,
                    max: 1.35,
                    step: 0.02,
                    fmt: pct,
                  },
                  {
                    key: 'aggression',
                    label: 'Agressividade',
                    min: 0.05,
                    max: 1.5,
                    step: 0.05,
                    fmt: pct,
                  },
                  {
                    key: 'defensiveness',
                    label: 'Defesa',
                    min: 0.0,
                    max: 1.0,
                    step: 0.05,
                    fmt: pct,
                  },
                  {
                    key: 'brakingBias',
                    label: 'Freio Tardio (>100% mergulha)',
                    min: 0.85,
                    max: 1.18,
                    step: 0.01,
                    fmt: pct,
                  },
                  {
                    key: 'consistency',
                    label: 'Consistência (menos erros)',
                    min: 0.65,
                    max: 1.0,
                    step: 0.01,
                    fmt: pct,
                  },
                  {
                    key: 'preferredLane',
                    label: 'Faixa Lateral de Largada',
                    min: -4.5,
                    max: 4.5,
                    step: 0.1,
                    fmt: (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} m`,
                  },
                ] as const
              ).map((item) => {
                const val = activePilot[item.key];
                return (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="text-white/90 font-medium">{item.label}</span>
                      <span className="font-display font-bold tabular-nums text-white">
                        {item.fmt(val)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={item.min}
                      max={item.max}
                      step={item.step}
                      value={val}
                      onChange={(e) => {
                        const parsed = Number.parseFloat(e.target.value);
                        if (Number.isFinite(parsed)) {
                          handleUpdatePilot(selectedPilotId, { [item.key]: parsed });
                        }
                      }}
                      onPointerUp={(e) => e.currentTarget.blur()}
                      onKeyDown={blockSliderKeys}
                      className="w-full h-1.5 rounded-lg appearance-none bg-white/20 accent-white cursor-pointer border border-white/30"
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )}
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
