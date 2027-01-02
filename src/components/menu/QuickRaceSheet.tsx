import { useEffect, useId, useRef, type CSSProperties, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Flag } from 'lucide-react';
import { CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';
import { CAR_CLASSES, getCarClass, getCarRankingEntry } from '../../engine/vehicles/carClasses';
import { MAPS, MAP_IDS, type MapId } from '../../engine/world/mapDefs';
import { GameButton } from '../ui';
import './quickRace.css';

export interface QuickRaceSheetProps {
  open: boolean;
  selectedCarId: CarModelId;
  /** Mapa escolhido para a corrida rápida (quickMapId no App). */
  activeMapId: MapId;
  switchingCar?: boolean;
  onSelectMap: (id: MapId) => void;
  /** Inicia a corrida rápida (onPlay do App). */
  onLaunch: () => void;
  onClose: () => void;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      el.tabIndex >= 0 &&
      el.getClientRects().length > 0,
  );
}

/**
 * Sheet compacto de corrida rápida (overlay modal sobre o menu).
 * Foco inicial em LARGAR; Esc / clique fora / CANCELAR fecham e devolvem o foco ao gatilho.
 */
export function QuickRaceSheet({
  open,
  selectedCarId,
  activeMapId,
  switchingCar = false,
  onSelectMap,
  onLaunch,
  onClose,
}: QuickRaceSheetProps) {
  const spec = CAR_SPECS[selectedCarId];
  const carClass = getCarClass(selectedCarId);
  const classMeta = CAR_CLASSES[carClass];
  const ranking = getCarRankingEntry(selectedCarId);

  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const launchRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusFrame = window.requestAnimationFrame(() => {
      const launch = launchRef.current;
      const cancel = cancelRef.current;
      const target = launch && !launch.disabled ? launch : cancel ?? dialogRef.current;
      target?.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = getFocusable(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || active === dialog || !dialog.contains(active)) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      const previous = previousFocusRef.current;
      if (previous && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const handleBackdropMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  const sheetStyle = {
    '--gr-class-color': classMeta.color,
    '--gr-class-soft': classMeta.softColor,
  } as CSSProperties;

  return createPortal(
    <div
      className="ui-modal-layer cr-quick-layer"
      onMouseDown={handleBackdropMouseDown}
      data-testid="quick-sheet-layer"
    >
      <div
        ref={dialogRef}
        className="ui-modal ui-modal--md cr-quick-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        style={sheetStyle}
        data-testid="quick-sheet"
      >
        <div className="ui-modal__head cr-quick-head">
          <div className="ui-modal__heading">
            <span className="ui-label ui-label--accent ui-modal__eyebrow">Corrida rápida</span>
            <h2 id={titleId} className="ui-modal__title">
              CORRIDA RÁPIDA
            </h2>
          </div>
        </div>

        <div className="ui-modal__body cr-quick-body">
          <div className="cr-quick-car" data-testid="quick-car">
            <span
              className="cr-quick-swatch"
              style={{ backgroundColor: spec.swatchHex }}
              aria-hidden="true"
            />
            <div className="cr-quick-car-text">
              <span className="cr-quick-car-name">{spec.name}</span>
              <span className="cr-quick-car-meta">
                {spec.subtitle} · #{ranking.position} · índice {ranking.index.toFixed(1)}
              </span>
            </div>
            <span className={`cr-quick-class is-${carClass}`}>
              <span className="cr-quick-class-letter" aria-hidden="true">
                {carClass}
              </span>
              Classe {carClass}
            </span>
          </div>

          <div className="cr-quick-maps-block">
            <span className="cr-quick-label">Circuito</span>
            <div className="cr-quick-maps" role="group" aria-label="Escolher circuito">
              {MAP_IDS.map((id) => {
                const map = MAPS[id];
                const active = id === activeMapId;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`cr-quick-map${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    aria-label={`${map.name} — ${map.subtitle}`}
                    title={`${map.name} · ${map.subtitle}`}
                    onClick={() => onSelectMap(id)}
                    data-testid={`quick-map-${id}`}
                  >
                    <span className="cr-quick-map-name">{map.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="cr-quick-note" id={descId}>
            3 voltas · 4 rivais
          </p>
        </div>

        <div className="ui-modal__footer cr-quick-actions">
          <GameButton
            ref={cancelRef}
            variant="ghost"
            size="md"
            kbd="Esc"
            className="cr-quick-cancel"
            onClick={onClose}
            data-testid="quick-close"
          >
            CANCELAR
          </GameButton>
          <GameButton
            ref={launchRef}
            variant="primary"
            size="lg"
            kbd="Enter"
            className="cr-quick-launch"
            icon={<Flag size={18} />}
            onClick={onLaunch}
            disabled={switchingCar}
            data-testid="quick-launch"
          >
            LARGAR
          </GameButton>
        </div>
      </div>
    </div>,
    document.body,
  );
}
