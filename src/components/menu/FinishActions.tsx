import React from 'react';
import { Car, ChevronRight, Home, RotateCcw, Trophy } from 'lucide-react';
import { Kbd } from './ui';
import './classicRacingUI.css';

export interface FinishChampionshipAction {
  label: string;
  title?: string;
  onClick: () => void;
}

export interface FinishActionsProps {
  onRestart: () => void;
  onExitToMenu: () => void;
  onOpenGarage: () => void;
  /** Quando presente (modo campeonato), substitui "Revanche" pela ação principal do campeonato. */
  championshipAction?: FinishChampionshipAction | null;
}

/** Ações do sistema exibidas sobre a tela de chegada do VITÓRIA (sem alterá-la). */
export function FinishActions({
  onRestart,
  onExitToMenu,
  onOpenGarage,
  championshipAction = null,
}: FinishActionsProps) {
  return (
    <div
      className="ch-ui ch-finish-actions"
      role="group"
      aria-label="Ações após a corrida"
      data-testid="finish-actions"
    >
      {championshipAction ? (
        <button
          type="button"
          className="ch-btn is-gold"
          onClick={championshipAction.onClick}
          aria-label={championshipAction.label}
          title={championshipAction.title ?? championshipAction.label}
          data-testid="finish-champ-primary"
        >
          <Trophy /> <span className="ch-finish-label">{championshipAction.label}</span>{' '}
          <ChevronRight />
          <Kbd tone="dark">Enter</Kbd>
        </button>
      ) : (
        <button
          type="button"
          className="ch-btn is-gold"
          onClick={onRestart}
          aria-label="Revanche — reiniciar corrida"
          title="Revanche (Enter)"
          data-testid="finish-restart"
        >
          <RotateCcw /> <span className="ch-finish-label">Revanche</span> <Kbd tone="dark">Enter</Kbd>
        </button>
      )}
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
        aria-label={championshipAction ? 'Voltar ao menu — Classes e campeonatos' : 'Voltar ao menu principal'}
        title={championshipAction ? 'Classes e campeonatos' : 'Menu principal'}
        data-testid="finish-menu"
      >
        <Home /> <span className="ch-finish-label">Menu</span>
      </button>
    </div>
  );
}

export default FinishActions;
