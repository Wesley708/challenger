import React from 'react';
import { RefreshCw, RotateCcw, SlidersHorizontal, Users } from 'lucide-react';
import {
  DEFAULT_NPC_PRESET_ID,
  isNpcPresetActive,
  OFFICIAL_NPC_PRESETS,
} from '../../engine/race/npcPresets';
import type { NpcBindings } from './types';

export function RivalsPanel({ npc }: { npc: NpcBindings }) {
  const activePreset = OFFICIAL_NPC_PRESETS.find((preset) => isNpcPresetActive(preset, npc.tuning));
  const activeId = activePreset?.id ?? null;

  return (
    <div className="ch-stack">
      <div className="ch-panel-head">
        <div>
          <h2 className="ch-panel-title">
            Rivais <em>· Dificuldade</em>
          </h2>
          <p className="ch-panel-desc">
            Escolha o ritmo dos 4 pilotos de IA. O preset vira o ponto de partida; ajustes finos ficam
            no painel completo.
          </p>
        </div>
        <span className={`ch-chip ${activePreset ? 'is-gold' : ''}`}>
          <Users size={12} /> {activePreset ? activePreset.name.split(' (')[0] : 'Personalizado'}
        </span>
      </div>

      <div className="ch-grid-2" role="group" aria-label="Presets de dificuldade dos rivais">
        {OFFICIAL_NPC_PRESETS.map((preset) => {
          const active = preset.id === activeId;
          return (
            <button
              key={preset.id}
              type="button"
              className="ch-preset-card"
              aria-pressed={active}
              onClick={() => npc.onApplyPreset(preset.patch)}
              title={preset.description}
            >
              <span className="ch-preset-name">
                <span>{preset.name}</span>
                {preset.paceHint ? <span className="ch-preset-pace">{preset.paceHint}</span> : null}
              </span>
              <span className="ch-preset-desc">{preset.description}</span>
            </button>
          );
        })}
      </div>

      <div className="ch-card">
        <div className="ch-card-head">
          <span className="ch-card-title">
            <SlidersHorizontal /> Ajuste fino
          </span>
          <span className="ch-card-hint">
            Preset padrão: {OFFICIAL_NPC_PRESETS.find((p) => p.id === DEFAULT_NPC_PRESET_ID)?.name ?? 'Equilibrado'}
          </span>
        </div>
        <div className="ch-row is-wrap" style={{ gap: 8 }}>
          <button
            type="button"
            className="ch-btn is-gold"
            onClick={npc.onOpenPanel}
            aria-label="Abrir painel completo de tuning de NPCs"
          >
            <SlidersHorizontal /> Abrir painel de tuning
          </button>
          <button type="button" className="ch-btn" onClick={npc.onRespawn}>
            <RefreshCw /> Respawnar rivais
          </button>
          <button type="button" className="ch-btn" onClick={npc.onReset}>
            <RotateCcw /> Restaurar padrão
          </button>
        </div>
        <p className="ch-card-hint" style={{ marginTop: 8 }}>
          O painel completo permite editar velocidade, aceleração, agressividade, traçado e cada
          piloto individualmente. Tudo é salvo automaticamente.
        </p>
      </div>

      <div className="ch-card">
        <div className="ch-card-head">
          <span className="ch-card-title">Campeonatos por classe (A · B · C)</span>
        </div>
        <p className="ch-card-hint" style={{ margin: 0 }}>
          Na corrida rápida os 4 rivais continuam no grid clássico (Muscle 1970 + preset de ritmo
          acima). Já no <strong>Campeonato por classe</strong> (aba Classes), os 4 pilotos recebem
          carros sorteados da mesma classe do seu carro e cada um usa a física/spec do carro
          sorteado — os presets de ritmo continuam valendo como ajuste fino de pilotagem.
        </p>
      </div>
    </div>
  );
}
