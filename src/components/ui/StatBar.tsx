import { forwardRef, useId, type HTMLAttributes, type ReactNode } from 'react';
import './ui.css';

export type StatBarTone = 'accent' | 'steel' | 'positive' | 'danger';
export type StatBarSize = 'sm' | 'md' | 'lg';

export interface StatBarProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Rótulo da estatística (também nomeia a barra para leitores de tela). */
  label: ReactNode;
  /** Valor exibido à direita do rótulo. Se omitido, só a barra é mostrada. */
  value?: ReactNode;
  /** Unidade pequena ao lado do valor (ex.: `"km/h"`, `"cv"`, `"kg"`). */
  unit?: ReactNode;
  /** Texto auxiliar abaixo da barra (ex.: `"+12 vs. classe B"`). */
  delta?: ReactNode;
  /** Ícone decorativo antes do rótulo. */
  icon?: ReactNode;
  /** Preenchimento da barra, de 0 a 100. Valores fora da faixa são limitados. */
  percent?: number;
  /** Valor máximo semântico de `aria-valuenow` (a barra continua normalizada em 0–100%). */
  max?: number;
  /** Texto alternativo para `aria-valuetext` (ex.: `"82 de 100"`). */
  valueText?: string;
  tone?: StatBarTone;
  size?: StatBarSize;
  /** Sobrescreve o nome acessível da barra (quando o rótulo é só visual/icônico). */
  ariaLabel?: string;
}

/**
 * Estatística com barra de progresso acessível (`role="progressbar"`).
 */
export const StatBar = forwardRef<HTMLDivElement, StatBarProps>(function StatBar(
  {
    label,
    value,
    unit,
    delta,
    icon,
    percent = 0,
    max = 100,
    valueText,
    tone = 'accent',
    size = 'md',
    ariaLabel,
    className,
    ...rest
  },
  ref,
) {
  const labelId = useId();
  const safePercent = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  const ariaNow = Math.round((safePercent / 100) * safeMax);

  const classes = ['ui-stat', `ui-stat--${size}`, className].filter(Boolean).join(' ');

  return (
    <div ref={ref} className={classes} {...rest}>
      <div className="ui-stat__head">
        <span id={labelId} className="ui-stat__label">
          {icon ? <span aria-hidden="true">{icon}</span> : null}
          {label}
        </span>

        {value !== undefined && value !== null ? (
          <span className="ui-stat__value">
            {value}
            {unit !== undefined && unit !== null ? (
              <small className="ui-stat__unit">{unit}</small>
            ) : null}
          </span>
        ) : null}
      </div>

      <div
        className="ui-stat-bar"
        role="progressbar"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : labelId}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={ariaNow}
        aria-valuetext={valueText}
      >
        <span
          className={`ui-stat-fill ui-stat-fill--${tone}`}
          style={{ width: `${safePercent}%` }}
        />
      </div>

      {delta !== undefined && delta !== null ? (
        <span className={`ui-stat__delta ui-stat__delta--${tone}`}>{delta}</span>
      ) : null}
    </div>
  );
});

StatBar.displayName = 'StatBar';
