import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import './ui.css';

export type GameButtonVariant = 'default' | 'primary' | 'ghost' | 'danger' | 'steel';
export type GameButtonSize = 'sm' | 'md' | 'lg' | 'xl';

export interface GameButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `primary` = CTA âmbar; `ghost` = secundária discreta; `danger` = alerta; `steel` = destaque em aço. */
  variant?: GameButtonVariant;
  size?: GameButtonSize;
  /** Ocupa toda a largura disponível. */
  block?: boolean;
  /** Ícone à esquerda (decorativo, `aria-hidden`). */
  icon?: ReactNode;
  /** Ícone à direita (decorativo, `aria-hidden`). */
  iconAfter?: ReactNode;
  /** Atalho de teclado exibido à direita, ex.: `"Enter"`, `"Esc"`. */
  kbd?: ReactNode;
  /** Botão só de ícone (quadrado). Informe `aria-label`. */
  iconOnly?: boolean;
  /** Exibe spinner, desabilita e marca `aria-busy`. */
  loading?: boolean;
  /** Texto acessível de fallback durante o loading em botões só de ícone. */
  loadingLabel?: string;
}

/**
 * Botão base do design system "console arcade".
 * Aceita todas as props nativas de `<button>` (type, onClick, aria-*, disabled, etc.).
 */
export const GameButton = forwardRef<HTMLButtonElement, GameButtonProps>(function GameButton(
  {
    variant = 'default',
    size = 'md',
    block = false,
    icon,
    iconAfter,
    kbd,
    iconOnly = false,
    loading = false,
    loadingLabel = 'Carregando',
    className,
    children,
    type = 'button',
    disabled,
    'aria-busy': ariaBusy,
    'aria-label': ariaLabel,
    ...rest
  },
  ref,
) {
  const classes = [
    'ui-btn',
    variant !== 'default' ? `ui-btn--${variant}` : null,
    `ui-btn--${size}`,
    block ? 'ui-btn--block' : null,
    iconOnly ? 'ui-btn--icon' : null,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const hasLabel = children !== undefined && children !== null && children !== false && children !== '';

  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={ariaBusy ?? (loading || undefined)}
      aria-label={ariaLabel}
      {...rest}
    >
      {loading ? (
        <span className="ui-btn__spinner" aria-hidden="true" />
      ) : icon ? (
        <span className="ui-btn__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}

      {iconOnly && loading && !ariaLabel ? <span className="ui-sr-only">{loadingLabel}</span> : null}

      {hasLabel ? <span className="ui-btn__label">{children}</span> : null}

      {iconAfter ? (
        <span className="ui-btn__icon ui-btn__icon--after" aria-hidden="true">
          {iconAfter}
        </span>
      ) : null}

      {kbd !== undefined && kbd !== null && kbd !== false ? (
        <kbd className="ui-kbd ui-btn__kbd" aria-hidden="true">
          {kbd}
        </kbd>
      ) : null}
    </button>
  );
});

GameButton.displayName = 'GameButton';
