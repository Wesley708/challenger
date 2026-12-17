import React from 'react';
import { Car, Home, RotateCcw } from 'lucide-react';
import { Kbd } from './ui';
import './challengerUI.css';

export interface FinishActionsProps {
  onRestart: () => void;
  onExitToMenu: () => void;
  onOpenGarage: () => void;
}

/** Ações do sistema exibidas sobre a tela de chegada do VITÓRIA (sem alterá-la). */
export function FinishActions({ onRestart, onExitToMenu, onOpenGarage }: FinishActionsProps) {
  return (
    <div
      className="ch-ui ch-finish-actions"
      role="group"
      aria-label="Ações após a corrida"
    >
      <button
        type="button"
        className="ch-btn is-gold"
        onClick={onRestart}
        aria-label="Revanche — reiniciar corrida"
        title="Revanche (Enter)"
      >
        <RotateCcw /> <span className="ch-finish-label">Revanche</span> <Kbd tone="dark">Enter</Kbd>
      </button>
      <button
        type="button"
        className="ch-btn"
        onClick={onOpenGarage}
        aria-label="Ir para a garagem"
        title="Garagem"
      >
        <Car /> <span className="ch-finish-label">Garagem</span>
      </button>
      <button
        type="button"
        className="ch-btn"
        onClick={onExitToMenu}
        aria-label="Voltar ao menu principal"
        title="Menu principal"
      >
        <Home /> <span className="ch-finish-label">Menu principal</span>
      </button>
    </div>
  );
}

export default FinishActions;
