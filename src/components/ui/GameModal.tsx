import {
  useEffect,
  useId,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './ui.css';

export type GameModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface GameModalProps {
  open: boolean;
  onClose: () => void;
  /** Título do diálogo; também define `aria-labelledby`. */
  title: ReactNode;
  /** Sobretítulo curto acima do título. */
  eyebrow?: ReactNode;
  /** Descrição curta; ligada automaticamente a `aria-describedby`. */
  description?: ReactNode;
  /** Ícone decorativo ao lado do título. */
  icon?: ReactNode;
  children?: ReactNode;
  /** Ações do rodapé (ex.: `<GameButton variant="primary">Confirmar</GameButton>`). */
  footer?: ReactNode;
  size?: GameModalSize;
  className?: string;
  id?: string;
  /** Fecha ao clicar fora do diálogo (padrão: `true`). */
  closeOnBackdrop?: boolean;
  /** Fecha com Escape (padrão: `true`). */
  closeOnEsc?: boolean;
  /** Exibe o botão "X" no canto superior direito (padrão: `true`). */
  showCloseButton?: boolean;
  /** Nome acessível do botão fechar. */
  closeLabel?: string;
  /** Elemento que deve receber foco ao abrir; padrão: `[data-autofocus]` ou primeiro focável. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Trava o scroll do body enquanto aberto (padrão: `true`). */
  lockScroll?: boolean;
  /** Sobrescreve `aria-describedby` (por padrão aponta para `description`). */
  'aria-describedby'?: string;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute('disabled') &&
      element.getAttribute('aria-hidden') !== 'true' &&
      element.tabIndex >= 0 &&
      element.getClientRects().length > 0,
  );
}

/**
 * Diálogo modal acessível do design system:
 * portal para `document.body`, foco inicial, focus trap, Escape, clique no backdrop,
 * restauração do foco anterior e travamento de scroll.
 */
export function GameModal({
  open,
  onClose,
  title,
  eyebrow,
  description,
  icon,
  children,
  footer,
  size = 'md',
  className,
  id,
  closeOnBackdrop = true,
  closeOnEsc = true,
  showCloseButton = true,
  closeLabel = 'Fechar',
  initialFocusRef,
  lockScroll = true,
  'aria-describedby': ariaDescribedBy,
}: GameModalProps) {
  const generatedId = useId();
  const baseId = id ?? generatedId;
  const titleId = `${baseId}-title`;
  const descriptionId = description ? `${baseId}-desc` : undefined;

  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeOnEscRef = useRef(closeOnEsc);

  useEffect(() => {
    onCloseRef.current = onClose;
    closeOnEscRef.current = closeOnEsc;
  }, [onClose, closeOnEsc]);

  useEffect(() => {
    if (!open) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = document.body.style.overflow;
    if (lockScroll) document.body.style.overflow = 'hidden';

    const focusFrame = window.requestAnimationFrame(() => {
      const preferred = initialFocusRef?.current;
      const autoFocus = dialog.querySelector<HTMLElement>('[data-autofocus]');
      const target = preferred ?? autoFocus ?? getFocusable(dialog)[0] ?? dialog;
      target.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Mantém o diálogo modal: o jogo por trás não deve receber o Escape.
        event.stopPropagation();
        if (closeOnEscRef.current) {
          event.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (event.key !== 'Tab') return;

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
      if (lockScroll) document.body.style.overflow = previousOverflow;

      const previous = previousFocusRef.current;
      if (previous && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open, lockScroll, initialFocusRef]);

  if (!open || typeof document === 'undefined') return null;

  const handleBackdropMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (closeOnBackdrop && event.target === event.currentTarget) {
      onClose();
    }
  };

  const dialogClasses = ['ui-modal', `ui-modal--${size}`, className].filter(Boolean).join(' ');
  const describedBy = ariaDescribedBy ?? descriptionId;

  return createPortal(
    <div className="ui-modal-layer" onMouseDown={handleBackdropMouseDown}>
      <div
        ref={dialogRef}
        id={id}
        className={dialogClasses}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        <div className="ui-modal__head">
          {icon ? (
            <span className="ui-modal__icon" aria-hidden="true">
              {icon}
            </span>
          ) : null}

          <div className="ui-modal__heading">
            {eyebrow ? (
              <span className="ui-label ui-label--accent ui-modal__eyebrow">{eyebrow}</span>
            ) : null}
            <h2 id={titleId} className="ui-modal__title">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="ui-modal__desc">
                {description}
              </p>
            ) : null}
          </div>
        </div>

        {showCloseButton ? (
          <button
            type="button"
            className="ui-modal__close"
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
          >
            <X size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        ) : null}

        <div className="ui-modal__body">{children}</div>

        {footer ? <div className="ui-modal__footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
