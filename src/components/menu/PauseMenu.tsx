import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  Home,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Settings,
} from 'lucide-react';
import { MAPS, getActiveMapId } from '../../engine/world/mapDefs';
import { GameButton } from '../ui';
import '../ui/ui.css';
import './pauseResult.css';
import { SettingsPanel } from './SettingsPanel';
import type { SettingsBindings } from './types';

export interface PauseMenuProps {
  visible: boolean;
  onResume: () => void;
  onRestart: () => void;
  onExitToMenu: () => void;
  settings: SettingsBindings;
  contextLabel?: string;
  compact?: boolean;
  /* ---- Props legadas aceitas e ignoradas (integração antiga do App) ---- */
  carName?: string;
  onOpenGarage?: () => void;
  onRecoverToTrack?: () => void;
  npc?: unknown;
}

type PauseView = 'main' | 'settings';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getAttribute('aria-hidden') !== 'true' && el.tabIndex >= 0 && el.getClientRects().length > 0,
  );
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'SELECT' ||
    tag === 'TEXTAREA' ||
    target.isContentEditable ||
    tag === 'AUDIO' ||
    tag === 'VIDEO'
  );
}

export function PauseMenu({
  visible,
  onResume,
  onRestart,
  onExitToMenu,
  settings,
  contextLabel,
  compact = false,
}: PauseMenuProps) {
  const [view, setView] = useState<PauseView>('main');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const continueRef = useRef<HTMLButtonElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Reseta a subview e prende o foco inicial ao abrir.
  useEffect(() => {
    if (!visible) {
      setView('main');
      return;
    }
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    continueRef.current?.focus({ preventScroll: true });
    return () => {
      const previous = previousFocusRef.current;
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [visible]);

  // Ao entrar/sair de Ajustes, garante foco dentro do diálogo.
  useEffect(() => {
    if (!visible) return;
    if (view === 'settings') {
      (backRef.current ?? dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR))?.focus({
        preventScroll: true,
      });
    } else {
      continueRef.current?.focus({ preventScroll: true });
    }
  }, [view, visible]);

  // Esc + foco preso + navegação por setas (PauseMenu é dono do teclado enquanto visível).
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (view === 'settings') {
          setView('main');
        } else {
          onResume();
        }
        return;
      }

      if (event.key === 'Tab') {
        const focusables = getFocusable(dialog);
        if (focusables.length === 0) {
          event.preventDefault();
          dialog.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || !dialog.contains(active)) {
            event.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (active === last || !dialog.contains(active)) {
          event.preventDefault();
          first.focus({ preventScroll: true });
        }
        return;
      }

      const isArrow =
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowRight' ||
        event.key === 'ArrowLeft';
      if (!isArrow || isEditableTarget(event.target)) return;

      const delta = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
      const focusables =
        view === 'main'
          ? Array.from(dialog.querySelectorAll<HTMLElement>('.cr-pause-actions button:not([disabled])'))
          : getFocusable(dialog);
      if (focusables.length === 0) return;
      const currentIndex = focusables.indexOf(document.activeElement as HTMLElement);
      const nextIndex =
        currentIndex < 0
          ? delta > 0
            ? 0
            : focusables.length - 1
          : (currentIndex + delta + focusables.length) % focusables.length;
      event.preventDefault();
      event.stopPropagation();
      focusables[nextIndex]?.focus({ preventScroll: true });
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [visible, view, onResume]);

  if (!visible) return null;

  const activeMap = MAPS[getActiveMapId()] ?? MAPS.coast;
  const context = contextLabel ?? `Corrida rápida · ${activeMap.name}`;
  const fullscreenLabel = settings.isFullscreen ? 'Sair da tela cheia' : 'Tela cheia';

  const settingsPanelProps = {
    settings,
    embedded: true,
    onBack: () => setView('main'),
  };

  return (
    <div
      className="ui-modal-layer cr-pause-layer"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (view === 'settings') setView('main');
        else onResume();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pause-menu-title"
        className={`ui-modal ui-modal--sm cr-pause-modal${view === 'settings' ? ' is-settings' : ''}${
          compact ? ' is-compact' : ''
        }`}
        data-testid="pause-menu"
        data-pause-view={view}
        tabIndex={-1}
      >
        <div className="ui-modal__head">
          <div className="ui-modal__heading">
            <span className="ui-label ui-label--accent ui-modal__eyebrow">
              {view === 'main' ? 'CORRIDA PAUSADA' : 'PAUSA · AJUSTES'}
            </span>
            <h2 id="pause-menu-title" className="ui-modal__title">
              {view === 'main' ? 'PAUSA' : 'AJUSTES'}
            </h2>
            {view === 'main' && <p className="cr-pause-context">{context}</p>}
          </div>

          <div className="cr-pause-head-actions">
            {view === 'settings' && (
              <GameButton
                ref={backRef}
                type="button"
                variant="ghost"
                size="sm"
                icon={<ChevronLeft size={16} aria-hidden="true" />}
                onClick={() => setView('main')}
                data-testid="back-btn"
              >
                VOLTAR
              </GameButton>
            )}
            <GameButton
              type="button"
              variant="ghost"
              size="sm"
              iconOnly
              className="cr-pause-fs"
              icon={
                settings.isFullscreen ? (
                  <Minimize2 size={18} aria-hidden="true" />
                ) : (
                  <Maximize2 size={18} aria-hidden="true" />
                )
              }
              aria-label={fullscreenLabel}
              title={fullscreenLabel}
              onClick={settings.onToggleFullscreen}
              data-testid="pause-fullscreen"
            />
          </div>
        </div>

        <div className="ui-modal__body cr-pause-body">
          {view === 'main' ? (
            <div className="cr-pause-actions">
              <GameButton
                ref={continueRef}
                type="button"
                variant="primary"
                size="lg"
                block
                icon={<Play size={17} fill="currentColor" aria-hidden="true" />}
                kbd="Esc"
                onClick={onResume}
                data-testid="pause-continue"
              >
                CONTINUAR
              </GameButton>
              <GameButton
                type="button"
                variant="default"
                size="md"
                block
                icon={<RotateCcw size={16} aria-hidden="true" />}
                onClick={onRestart}
                data-testid="pause-restart"
              >
                REINICIAR
              </GameButton>
              <GameButton
                type="button"
                variant="default"
                size="md"
                block
                icon={<Settings size={16} aria-hidden="true" />}
                onClick={() => setView('settings')}
                data-testid="pause-settings"
              >
                AJUSTES
              </GameButton>
              <GameButton
                type="button"
                variant="danger"
                size="md"
                block
                icon={<Home size={16} aria-hidden="true" />}
                onClick={onExitToMenu}
                data-testid="pause-exit"
              >
                SAIR PARA O MENU
              </GameButton>
            </div>
          ) : (
            <SettingsPanel {...(settingsPanelProps as { settings: SettingsBindings })} />
          )}
        </div>
      </div>
    </div>
  );
}

export default PauseMenu;
