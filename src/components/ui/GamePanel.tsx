import { useId, type ElementType, type HTMLAttributes, type ReactNode } from 'react';
import './ui.css';

export type GamePanelVariant = 'glass' | 'solid' | 'raised';
export type GamePanelAccent = 'none' | 'accent' | 'steel' | 'positive' | 'danger';
export type GamePanelPadding = 'none' | 'sm' | 'md' | 'lg';

export interface GamePanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** Título curto, renderizado como heading com `id` ligado a `aria-labelledby`. */
  title?: ReactNode;
  /** Sobretítulo monoespaçado (kicker) acima do título. */
  eyebrow?: ReactNode;
  /** Ícone decorativo à esquerda do título. */
  icon?: ReactNode;
  /** Ações à direita do cabeçalho (botões, badges). */
  actions?: ReactNode;
  /** Rodapé fixo do painel (ações principais). */
  footer?: ReactNode;
  children?: ReactNode;
  /** `glass` (padrão, translúcido com blur), `solid` (opaco) ou `raised` (elevação maior). */
  variant?: GamePanelVariant;
  /** Barra de acento no topo na cor do tom escolhido. */
  accent?: GamePanelAccent;
  /** Converte a barra de acento em rail lateral (3px). */
  rail?: boolean;
  padding?: GamePanelPadding;
  /** Ativa rolagem interna no corpo (painéis com altura limitada). */
  scroll?: boolean;
  /** Elemento semântico raiz. */
  as?: 'section' | 'div' | 'aside' | 'article';
}

/**
 * Painel translúcido de HUD/menu — não é um card de site: use como overlay
 * sobre a cena 3D, com largura limitada (ex.: dentro de `.ui-dock`).
 */
export function GamePanel({
  title,
  eyebrow,
  icon,
  actions,
  footer,
  children,
  variant = 'glass',
  accent = 'none',
  rail = false,
  padding = 'md',
  scroll = false,
  as = 'section',
  className,
  'aria-labelledby': ariaLabelledBy,
  ...rest
}: GamePanelProps) {
  const generatedId = useId();
  const titleId = title ? `${generatedId}-title` : undefined;

  const classes = [
    'ui-panel',
    variant !== 'glass' ? `ui-panel--${variant}` : null,
    accent !== 'none' ? `ui-panel--${accent}` : null,
    rail ? 'ui-panel--rail' : null,
    `ui-panel--pad-${padding}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const hasHeading = Boolean(title || eyebrow);
  const hasHeader = Boolean(hasHeading || icon || actions);
  const Tag = as as ElementType;

  return (
    <Tag
      className={classes}
      aria-labelledby={ariaLabelledBy ?? titleId}
      {...rest}
    >
      {hasHeader ? (
        <div className="ui-panel__header">
          {icon ? (
            <span className="ui-panel__icon" aria-hidden="true">
              {icon}
            </span>
          ) : null}

          {hasHeading ? (
            <div className="ui-panel__heading">
              {eyebrow ? (
                <span className="ui-label ui-label--accent ui-panel__eyebrow">{eyebrow}</span>
              ) : null}
              {title ? (
                <h2 id={titleId} className="ui-panel__title">
                  {title}
                </h2>
              ) : null}
            </div>
          ) : null}

          {actions ? <div className="ui-panel__actions">{actions}</div> : null}
        </div>
      ) : null}

      <div className={`ui-panel__body${scroll ? ' ui-panel__body--scroll' : ''}`}>{children}</div>

      {footer ? <div className="ui-panel__footer">{footer}</div> : null}
    </Tag>
  );
}
