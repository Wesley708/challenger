import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Map as MapIcon,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Users,
  Wrench,
} from 'lucide-react';
import { GameButton, GamePanel } from '../ui';
import { CircuitsPanel } from './CircuitsPanel';
import { RivalsPanel } from './RivalsPanel';
import type { DevTab, NpcBindings, SettingsBindings } from './types';

export interface DevPanelProps {
  tab: DevTab;
  onTabChange: (tab: DevTab) => void;
  onBack: () => void;
  settings: SettingsBindings;
  npc: NpcBindings;
  onToggleDevMode?: () => void;
}

const DEV_TABS: { id: DevTab; label: string; icon: ReactNode }[] = [
  { id: 'circuits', label: 'Circuitos', icon: <MapIcon size={15} /> },
  { id: 'rivals', label: 'Rivais', icon: <Users size={15} /> },
  { id: 'time', label: 'Hora', icon: <Clock size={15} /> },
  { id: 'tuning', label: 'Tuning', icon: <Wrench size={15} /> },
];

const TIME_PRESETS: { hour: number; label: string }[] = [
  { hour: 6, label: '06:00' },
  { hour: 12, label: '12:00' },
  { hour: 17.5, label: '17:30' },
  { hour: 22, label: '22:00' },
];

export function DevPanel({
  tab,
  onTabChange,
  onBack,
  settings,
  npc,
  onToggleDevMode,
}: DevPanelProps) {
  const tabListRef = useRef<HTMLDivElement>(null);
  const { timeStr } = settings.formatTimeOfDay(settings.currentTime);
  const timeFill = `${Math.max(0, Math.min(100, (settings.currentTime / 24) * 100))}%`;

  const handleTabsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const order = DEV_TABS.map((t) => t.id);
    const current = order.indexOf(tab);
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (current + 1) % order.length;
    else if (event.key === 'ArrowLeft') nextIndex = (current - 1 + order.length) % order.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = order.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextId = order[nextIndex];
    onTabChange(nextId);
    const nextButton = tabListRef.current?.querySelector<HTMLButtonElement>(
      `[data-testid="dev-tab-${nextId}"]`,
    );
    nextButton?.focus({ preventScroll: true });
  };

  return (
    <div className="cr-page cr-dev-page" data-testid="dev-panel">
      <div className="cr-page__inner cr-dev">
        <header className="cr-page__head">
          <div className="cr-page__head-left">
            <GameButton
              variant="ghost"
              size="md"
              icon={<ChevronLeft size={18} />}
              onClick={onBack}
              data-testid="back-btn"
            >
              Voltar
            </GameButton>
            <h1 className="cr-page__title">DEV</h1>
            <span className="ui-badge ui-badge--accent cr-dev__badge">MODO DESENVOLVIMENTO</span>
          </div>

          <div className="cr-page__head-right">
            <button
              type="button"
              role="switch"
              aria-checked={settings.showFps}
              className={`cr-toggle-row cr-toggle-row--compact${settings.showFps ? ' is-on' : ''}`}
              onClick={settings.onToggleFps}
              data-testid="dev-fps-toggle"
              aria-label="Mostrar FPS"
            >
              <span className="cr-toggle-row__label">FPS</span>
              <span className={`cr-toggle${settings.showFps ? ' is-on' : ''}`} aria-hidden="true">
                <span className="cr-toggle__knob" />
              </span>
            </button>
            {onToggleDevMode ? (
              <GameButton
                variant="ghost"
                size="sm"
                onClick={onToggleDevMode}
                data-testid="dev-disable-btn"
              >
                Sair do DEV
              </GameButton>
            ) : null}
          </div>
        </header>

        <div
          ref={tabListRef}
          className="ui-tabs cr-dev__tabs"
          role="tablist"
          aria-label="Ferramentas de desenvolvimento"
          onKeyDown={handleTabsKeyDown}
        >
          {DEV_TABS.map((item) => {
            const active = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`dev-tab-${item.id}`}
                className="ui-tab"
                aria-selected={active}
                aria-controls={`dev-panel-${item.id}`}
                tabIndex={active ? 0 : -1}
                data-testid={`dev-tab-${item.id}`}
                onClick={() => onTabChange(item.id)}
              >
                <span className="ui-tab__icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="ui-tab__label">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div
          id={`dev-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`dev-tab-${tab}`}
          className={`cr-dev__body cr-dev__body--${tab}`}
        >
          {tab === 'circuits' ? (
            <div className="cr-dev__scroll">
              <CircuitsPanel />
            </div>
          ) : null}

          {tab === 'rivals' ? (
            <div className="cr-dev__scroll">
              <RivalsPanel npc={npc} />
            </div>
          ) : null}

          {tab === 'time' ? (
            <div className="cr-dev__scroll cr-dev__time">
              <GamePanel
                as="section"
                title="HORA DO DIA"
                icon={<Clock size={18} />}
                accent="steel"
                padding="md"
                className="cr-dev__card"
                actions={<span className="ui-badge cr-dev__value">{timeStr}</span>}
              >
                <div className="cr-dev__time-row">
                  <span className="cr-field-label">00:00</span>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={0.05}
                    value={settings.currentTime}
                    aria-label="Horário do dia (00:00 a 24:00)"
                    onChange={(event) => settings.onSetTime(Number.parseFloat(event.target.value))}
                    className="cr-range cr-grow"
                    data-testid="dev-time-range"
                    style={{ '--cr-fill': timeFill } as CSSProperties}
                  />
                  <span className="cr-field-label">24:00</span>
                </div>

                <div className="cr-dev__time-actions">
                  <button
                    type="button"
                    className="cr-icon-btn"
                    onClick={() => settings.onAdjustTime(-1)}
                    aria-label="Diminuir 1 hora"
                    title="−1h"
                    data-testid="dev-time-minus"
                  >
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <div className="cr-seg cr-seg--wrap cr-grow" role="group" aria-label="Horários rápidos">
                    {TIME_PRESETS.map((preset) => {
                      const active = Math.abs(settings.currentTime - preset.hour) < 0.06;
                      return (
                        <button
                          key={preset.hour}
                          type="button"
                          className="cr-seg__btn"
                          aria-pressed={active}
                          data-testid={`dev-time-preset-${preset.label.replace(':', '')}`}
                          aria-label={`Definir horário ${preset.label}`}
                          onClick={() => settings.onSetTime(preset.hour)}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="cr-icon-btn"
                    onClick={() => settings.onAdjustTime(1)}
                    aria-label="Aumentar 1 hora"
                    title="+1h"
                    data-testid="dev-time-plus"
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                </div>
              </GamePanel>
            </div>
          ) : null}

          {tab === 'tuning' ? (
            <div className="cr-dev__scroll cr-dev__tuning">
              <GamePanel
                as="section"
                title="TUNING"
                icon={<Wrench size={18} />}
                accent="accent"
                padding="md"
                className="cr-dev__card"
              >
                <div className="cr-dev__tuning-grid">
                  <div className="cr-dev__tuning-item">
                    <div className="cr-dev__tuning-text">
                      <strong>Dirigibilidade</strong>
                      <span>Suspensão, direção, câmbio, freio e física.</span>
                    </div>
                    <GameButton
                      variant="primary"
                      size="md"
                      icon={<SlidersHorizontal size={16} />}
                      onClick={settings.onOpenHandlingPanel}
                      data-testid="dev-open-handling"
                    >
                      Abrir painel de dirigibilidade
                    </GameButton>
                  </div>

                  <div className="cr-dev__tuning-item">
                    <div className="cr-dev__tuning-text">
                      <strong>NPCs</strong>
                      <span>Ritmo, agressividade e traçado de cada rival.</span>
                    </div>
                    <GameButton
                      variant="primary"
                      size="md"
                      icon={<Users size={16} />}
                      onClick={npc.onOpenPanel}
                      data-testid="dev-open-npc"
                    >
                      Abrir painel de NPCs
                    </GameButton>
                  </div>

                  <div className="cr-dev__tuning-item cr-dev__tuning-item--row">
                    <div className="cr-dev__tuning-text">
                      <strong>Rivais na pista</strong>
                      <span>Reposicionar no grid ou restaurar o preset padrão.</span>
                    </div>
                    <div className="cr-dev__tuning-actions">
                      <GameButton
                        variant="default"
                        size="md"
                        icon={<RefreshCw size={16} />}
                        onClick={npc.onRespawn}
                        data-testid="dev-respawn-npcs"
                      >
                        Respawnar rivais
                      </GameButton>
                      <GameButton
                        variant="ghost"
                        size="md"
                        icon={<RotateCcw size={16} />}
                        onClick={npc.onReset}
                        data-testid="dev-reset-npcs"
                      >
                        Restaurar padrão
                      </GameButton>
                    </div>
                  </div>
                </div>
              </GamePanel>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default DevPanel;
