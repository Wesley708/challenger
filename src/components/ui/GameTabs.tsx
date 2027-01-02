import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import './ui.css';

export interface GameTab<T extends string = string> {
  id: T;
  label: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
  /** `id` do elemento `role="tabpanel"` controlado por esta aba (vira `aria-controls`). */
  controls?: string;
  /** Sobrescreve o nome acessível da aba. */
  ariaLabel?: string;
}

export interface GameTabsProps<T extends string = string> {
  tabs: readonly GameTab<T>[];
  /** `id` da aba ativa (controlado). */
  value: T;
  onChange: (id: T) => void;
  /** Nome acessível da lista de abas (obrigatório). */
  ariaLabel: string;
  size?: 'sm' | 'md' | 'lg';
  /** Distribui as abas igualmente pela largura disponível. */
  block?: boolean;
  className?: string;
  /** `id` da raiz; os botões recebem `${id}-tab-${tab.id}`. */
  id?: string;
}

/**
 * Lista de abas acessível (`role="tablist"`) com navegação por setas, Home e End.
 * A ativação é automática ao mover o foco (padrão WAI-ARIA para painéis locais).
 *
 * O painel correspondente deve usar `role="tabpanel"` e, opcionalmente,
 * `aria-labelledby={`${id}-tab-${abaAtiva}`}` (passe `id` explicitamente).
 */
export function GameTabs<T extends string = string>({
  tabs,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  block = false,
  className,
  id,
}: GameTabsProps<T>) {
  const generatedId = useId();
  const baseId = id ?? generatedId;
  const listRef = useRef<HTMLDivElement>(null);

  const activeTab = tabs.find((tab) => tab.id === value && !tab.disabled);
  const focusableId = activeTab?.id ?? tabs.find((tab) => !tab.disabled)?.id;

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let targetPos: number | null = null;

    const enabled = tabs
      .map((tab, index) => ({ tab, index }))
      .filter(({ tab }) => !tab.disabled);
    if (enabled.length === 0) return;

    const currentEnabledPos = enabled.findIndex(({ index }) => index === currentIndex);
    if (currentEnabledPos < 0) return;

    switch (event.key) {
      case 'ArrowRight':
        targetPos = (currentEnabledPos + 1) % enabled.length;
        break;
      case 'ArrowLeft':
        targetPos = (currentEnabledPos - 1 + enabled.length) % enabled.length;
        break;
      case 'Home':
        targetPos = 0;
        break;
      case 'End':
        targetPos = enabled.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const next = enabled[targetPos];
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons?.[next.index]?.focus();
    if (next.tab.id !== value) {
      onChange(next.tab.id);
    }
  };

  const classes = [
    'ui-tabs',
    `ui-tabs--${size}`,
    block ? 'ui-tabs--block' : null,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={listRef}
      id={id}
      className={classes}
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation="horizontal"
    >
      {tabs.map((tab, index) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            id={`${baseId}-tab-${tab.id}`}
            type="button"
            role="tab"
            className="ui-tab"
            aria-selected={selected}
            aria-label={tab.ariaLabel}
            aria-controls={tab.controls}
            tabIndex={tab.id === focusableId ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => {
              if (!tab.disabled && tab.id !== value) onChange(tab.id);
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            {tab.icon ? (
              <span className="ui-tab__icon" aria-hidden="true">
                {tab.icon}
              </span>
            ) : null}
            <span className="ui-tab__label">{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null ? (
              <span className="ui-tab__badge">{tab.badge}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
