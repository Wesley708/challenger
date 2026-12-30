import React, { useEffect, useRef, useState } from 'react';
import {
  Car,
  ChevronLeft,
  Home,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { MAPS, getActiveMapId } from '../../engine/world/mapDefs';
import { RivalsPanel } from './RivalsPanel';
import { SettingsPanel } from './SettingsPanel';
import type { NpcBindings, SettingsBindings } from './types';
import { Kbd } from './ui';
import './challengerUI.css';

export interface PauseMenuProps {
  visible: boolean;
  onResume: () => void;
  onRestart: () => void;
  onOpenGarage: () => void;
  onExitToMenu: () => void;
  onRecoverToTrack: () => void;
  settings: SettingsBindings;
  npc: NpcBindings;
  carName: string;
}

type PauseView = 'main' | 'settings' | 'rivals';

export function PauseMenu({
  visible,
  onResume,
  onRestart,
  onOpenGarage,
  onExitToMenu,
  onRecoverToTrack,
  settings,
  npc,
  carName,
}: PauseMenuProps) {
  const [view, setView] = useState<PauseView>('main');
  const resumeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!visible) {
      setView('main');
      return;
    }
    const id = window.setTimeout(() => resumeBtnRef.current?.focus(), 30);
    return () => window.clearTimeout(id);
  }, [visible]);

  useEffect(() => {
    if (visible && view === 'main') {
      resumeBtnRef.current?.focus();
    }
  }, [view, visible]);

  if (!visible) return null;

  const { timeStr, isNight } = settings.formatTimeOfDay(settings.currentTime);
  const activeMap = MAPS[getActiveMapId()] ?? MAPS.coast;

  return (
    <div className="ch-ui ch-overlay" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-menu-title"
        className={`ch-modal${view === 'main' ? '' : ' is-wide'}`}
      >
        <div className="ch-modal-head">
          <div>
            <span className="ch-modal-eyebrow">Corrida pausada</span>
            <h2 id="pause-menu-title" className="ch-modal-title">
              {view === 'main' && (
                <>
                  <Pause /> Pausado
                </>
              )}
              {view === 'settings' && (
                <>
                  <Settings /> Ajustes
                </>
              )}
              {view === 'rivals' && (
                <>
                  <Users /> Rivais
                </>
              )}
            </h2>
          </div>
          {view === 'main' ? (
            <button
              type="button"
              className="ch-icon-btn"
              onClick={onResume}
              aria-label="Retomar corrida"
              title="Retomar (Esc)"
            >
              <X />
            </button>
          ) : (
            <button type="button" className="ch-btn" onClick={() => setView('main')}>
              <ChevronLeft /> Voltar
            </button>
          )}
        </div>

        <div className="ch-modal-body">
          {view === 'main' && (
            <div className="ch-stack">
              <div className="ch-row is-wrap" style={{ gap: 8 }}>
                <span className="ch-chip is-gold">
                  <Car size={12} /> {carName}
                </span>
                <span className="ch-chip" title={`Circuito ativo: ${activeMap.name}`}>
                  <MapIcon size={12} /> {activeMap.name}
                </span>
                <span className="ch-chip" style={{ marginLeft: 'auto' }}>
                  {isNight ? 'Noite' : 'Dia'} · {timeStr}
                </span>
              </div>

              <div className="ch-modal-actions">
                <button
                  ref={resumeBtnRef}
                  type="button"
                  className="ch-btn ch-btn-primary is-primary-row"
                  onClick={onResume}
                >
                  <span className="ch-btn-row">
                    <Play style={{ fill: 'currentColor' }} /> Continuar
                  </span>
                  <Kbd tone="dark">Esc</Kbd>
                </button>
                <button type="button" className="ch-btn" onClick={onRestart}>
                  <RotateCcw /> Reiniciar corrida
                </button>
                <button type="button" className="ch-btn" onClick={onOpenGarage}>
                  <Car /> Garagem <span style={{ marginLeft: 'auto', opacity: 0.6, fontSize: 10 }}>troca de carro</span>
                </button>
                <button type="button" className="ch-btn" onClick={() => setView('settings')}>
                  <Settings /> Ajustes
                </button>
                <button type="button" className="ch-btn" onClick={() => setView('rivals')}>
                  <Users /> Rivais & tuning de IA
                </button>
                <button type="button" className="ch-btn" onClick={onRecoverToTrack} title="Volta o carro para a pista (U)">
                  <Undo2 style={{ color: 'var(--ch-gold)' }} /> Recuperar na pista
                  <span style={{ marginLeft: 'auto' }}>
                    <Kbd>U</Kbd>
                  </span>
                </button>
                <button type="button" className="ch-btn is-danger" onClick={onExitToMenu}>
                  <Home /> Sair para o menu principal
                </button>
              </div>

              <p className="ch-card-hint" style={{ textAlign: 'center', marginTop: 2 }}>
                O tempo, a física e os rivais ficam congelados enquanto você decide.
              </p>
            </div>
          )}

          {view === 'settings' && (
            <SettingsPanel
              settings={{
                ...settings,
                onOpenHandlingPanel: () => {
                  setView('main');
                  settings.onOpenHandlingPanel();
                },
              }}
            />
          )}

          {view === 'rivals' && (
            <RivalsPanel
              npc={{
                ...npc,
                onOpenPanel: () => {
                  setView('main');
                  npc.onOpenPanel();
                },
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default PauseMenu;
