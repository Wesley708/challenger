import React from 'react';
import {
  ArrowUpRight,
  Car,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Home,
  Map as MapIcon,
  Moon,
  Play,
  Settings,
  Sun,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CAR_LIST, CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';
import { OFFICIAL_NPC_PRESETS, isNpcPresetActive } from '../../engine/race/npcPresets';
import { MAPS, MAP_IDS, getActiveMapId } from '../../engine/world/mapDefs';
import { CircuitsPanel } from './CircuitsPanel';
import { GaragePanel, getCarDerivedSpecs } from './GaragePanel';
import { HowToPanel } from './HowToPanel';
import { RivalsPanel } from './RivalsPanel';
import { SettingsPanel } from './SettingsPanel';
import type { MenuPanel, NpcBindings, SettingsBindings } from './types';
import { Kbd } from './ui';
import './challengerUI.css';

export interface GameMenuProps {
  panel: MenuPanel;
  onPanelChange: (panel: MenuPanel) => void;
  onPlay: () => void;
  selectedCarId: CarModelId;
  switchingCar: boolean;
  onCycleCar: () => void;
  onSelectCar: (id: CarModelId) => void;
  settings: SettingsBindings;
  npc: NpcBindings;
  compactHud: boolean;
}

const NAV_ITEMS: { id: MenuPanel; label: string; icon: React.ReactNode }[] = [
  { id: 'home', label: 'Início', icon: <Home /> },
  { id: 'circuits', label: 'Circuitos', icon: <MapIcon /> },
  { id: 'garage', label: 'Garagem', icon: <Car /> },
  { id: 'settings', label: 'Ajustes', icon: <Settings /> },
  { id: 'rivals', label: 'Rivais', icon: <Users /> },
  { id: 'howto', label: 'Como Jogar', icon: <CircleHelp /> },
];

const SHORT_CAR_LABELS: Record<CarModelId, string> = {
  challenger: 'Challenger',
  i30: 'i30 N',
  baja_buggy: 'Baja',
  porsche_911: '911',
  urus: 'Urus',
  carro_rally: 'Rally',
};

export function GameMenu({
  panel,
  onPanelChange,
  onPlay,
  selectedCarId,
  switchingCar,
  onCycleCar,
  onSelectCar,
  settings,
  npc,
  compactHud,
}: GameMenuProps) {
  const spec = CAR_SPECS[selectedCarId];
  const derived = getCarDerivedSpecs(selectedCarId);
  const { timeStr, isNight } = settings.formatTimeOfDay(settings.currentTime);
  const effectiveVolume = settings.audioOn ? settings.volume : 0;
  const activeMap = MAPS[getActiveMapId()] ?? MAPS.coast;

  const carIndex = CAR_LIST.findIndex((c) => c.id === selectedCarId);
  const prevCar = CAR_LIST[(carIndex - 1 + CAR_LIST.length) % CAR_LIST.length];
  const nextCar = CAR_LIST[(carIndex + 1) % CAR_LIST.length];

  const activeNpcPreset = OFFICIAL_NPC_PRESETS.find((preset) => isNpcPresetActive(preset, npc.tuning));
  const activeNpcLabel = activeNpcPreset ? activeNpcPreset.name.split(' (')[0] : 'Personalizado';

  return (
    <div
      className={`ch-ui ch-screen ch-menu${panel !== 'home' ? ' is-subpanel' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Menu principal do Challenger"
    >
      <div className="ch-menu-scrim" aria-hidden="true" />

      <div className={`ch-menu-shell${panel === 'circuits' ? ' is-wide' : ''}`}>
        <header className="ch-topbar">
          <button
            type="button"
            className="ch-brand"
            onClick={() => onPanelChange('home')}
            aria-label="Voltar ao início do Challenger"
          >
            <span className="ch-brand-mark" aria-hidden="true">
              C
            </span>
            <span className="ch-brand-text">
              <span className="ch-brand-title">CHALLENGER</span>
              <span className="ch-brand-sub">Arcade Racing · R/T</span>
            </span>
          </button>

          <nav className="ch-nav" aria-label="Seções do menu">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="ch-nav-item"
                aria-current={panel === item.id ? 'page' : undefined}
                onClick={() => onPanelChange(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="ch-topbar-meta">
            <button
              type="button"
              className="ch-meta-link is-gold ch-brand-circuit"
              onClick={() => onPanelChange('circuits')}
              title={`Circuito ativo: ${activeMap.name} — trocar circuito`}
            >
              <MapIcon size={13} aria-hidden="true" />
              <span className="ch-brand-circuit-name">{activeMap.name}</span>
            </button>
            <span className="ch-meta-sep ch-brand-circuit" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              className="ch-meta-link"
              onClick={() => onPanelChange('settings')}
              title="Horário do dia na pista — abrir ajustes"
            >
              {isNight ? <Moon size={13} aria-hidden="true" /> : <Sun size={13} aria-hidden="true" />}
              <span className="ch-mono">{timeStr}</span>
            </button>
            <span className="ch-meta-sep" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              className="ch-meta-link"
              onClick={settings.onToggleAudio}
              aria-label={effectiveVolume === 0 ? 'Ativar áudio' : `Silenciar áudio (${effectiveVolume}%)`}
              title={effectiveVolume === 0 ? 'Ativar áudio' : `Som em ${effectiveVolume}% (clique para silenciar)`}
            >
              {effectiveVolume === 0 ? (
                <VolumeX size={13} aria-hidden="true" />
              ) : (
                <Volume2 size={13} aria-hidden="true" />
              )}
              <span className="ch-mono">{effectiveVolume}%</span>
            </button>
          </div>
        </header>

        <div className="ch-menu-stage">
          {panel === 'home' ? (
            <main className="ch-home-rail" key="home">
              <div className="ch-home-headline">
                <span className="ch-kicker">
                  {activeMap.name} · 3 voltas · Rivais: {activeNpcLabel}
                </span>
                <h1 className="ch-hero-title">Challenger</h1>
                <p className="ch-hero-sub">
                  Escolha sua máquina, ajuste o traçado e encare quatro rivais de IA entre o pôr do
                  sol e a madrugada.
                </p>
              </div>

              <section
                className="ch-showroom-card"
                aria-label="Carro selecionado"
                style={{ '--ch-car-color': spec.standingsColor } as React.CSSProperties}
              >
                <div className="ch-showroom-head">
                  <span
                    className="ch-swatch ch-showroom-swatch"
                    style={{ backgroundColor: spec.swatchHex }}
                    aria-hidden="true"
                  />
                  <div className="ch-showroom-title-wrap">
                    <span className="ch-showroom-eyebrow">
                      {switchingCar ? 'Carregando modelo…' : `Garagem · ${carIndex + 1}/${CAR_LIST.length}`}
                    </span>
                    <h2 className="ch-showroom-name">{spec.name}</h2>
                    <span className="ch-showroom-sub">{spec.subtitle}</span>
                  </div>
                  <button
                    type="button"
                    className="ch-showroom-more"
                    onClick={() => onPanelChange('garage')}
                    title="Abrir detalhes na garagem"
                  >
                    Garagem <ArrowUpRight size={13} aria-hidden="true" />
                  </button>
                </div>

                <div className="ch-showroom-specs">
                  <div className="ch-showroom-stat">
                    <span className="ch-showroom-stat-label">Vel. máx.</span>
                    <span className="ch-showroom-stat-val">
                      {derived.topSpeedKmh} <small>km/h</small>
                    </span>
                  </div>
                  <div className="ch-showroom-stat">
                    <span className="ch-showroom-stat-label">Peso</span>
                    <span className="ch-showroom-stat-val">
                      {derived.massKg} <small>kg</small>
                    </span>
                  </div>
                  <div className="ch-showroom-stat">
                    <span className="ch-showroom-stat-label">Conjunto</span>
                    <span className="ch-showroom-stat-val">
                      {derived.profile} <small>· {derived.gears}M</small>
                    </span>
                  </div>
                </div>

                <div className="ch-showroom-picker">
                  <button
                    type="button"
                    className="ch-icon-btn ch-picker-arrow"
                    onClick={() => onSelectCar(prevCar.id)}
                    disabled={switchingCar}
                    aria-label={`Carro anterior: ${prevCar.name}`}
                    title={`Anterior: ${prevCar.shortName}`}
                  >
                    <ChevronLeft />
                  </button>
                  <div className="ch-picker-dots" role="group" aria-label="Escolher carro no pátio">
                    {CAR_LIST.map((car) => {
                      const active = car.id === selectedCarId;
                      return (
                        <button
                          key={car.id}
                          type="button"
                          className="ch-picker-pill"
                          aria-pressed={active}
                          aria-label={`Selecionar ${car.name}`}
                          title={`${car.name} — ${car.subtitle}`}
                          onClick={() => onSelectCar(car.id)}
                          disabled={switchingCar}
                        >
                          <span
                            className="ch-picker-dot"
                            style={{ backgroundColor: car.swatchHex }}
                            aria-hidden="true"
                          />
                          <span className="ch-picker-label">
                            {SHORT_CAR_LABELS[car.id] ?? car.shortName}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="ch-icon-btn ch-picker-arrow"
                    onClick={onCycleCar}
                    disabled={switchingCar}
                    aria-label={`Próximo carro: ${nextCar.name}`}
                    title={`Próximo: ${nextCar.shortName}`}
                  >
                    <ChevronRight />
                  </button>
                </div>
              </section>

              <div className="ch-home-actions">
                <button
                  type="button"
                  className="ch-btn ch-btn-primary ch-btn-launch"
                  onClick={onPlay}
                  aria-label="Jogar corrida rápida — ir para a grade de largada"
                >
                  <Play />
                  <span className="ch-btn-xl-text">
                    JOGAR
                    <span className="ch-btn-xl-sub">
                      {activeMap.name} · largada na grade
                    </span>
                  </span>
                  <Kbd tone="dark">Enter</Kbd>
                </button>

                <button
                  type="button"
                  className="ch-btn ch-btn-circuit"
                  onClick={() => onPanelChange('circuits')}
                  title={`Trocar circuito (${MAP_IDS.length} disponíveis)`}
                >
                  <MapIcon />
                  <span>Circuitos</span>
                </button>
              </div>
            </main>
          ) : (
            <main
              className={`ch-panel ch-subpanel-frame${panel === 'circuits' ? ' is-wide' : ''}`}
              key={panel}
            >
              {panel === 'circuits' && <CircuitsPanel />}

              {panel === 'garage' && (
                <GaragePanel
                  selectedCarId={selectedCarId}
                  switchingCar={switchingCar}
                  onCycleCar={onCycleCar}
                  onSelectCar={onSelectCar}
                  onPlay={onPlay}
                />
              )}

              {panel === 'settings' && (
                <>
                  <div className="ch-panel-head">
                    <div>
                      <h2 className="ch-panel-title">
                        Ajustes <em>· sistema</em>
                      </h2>
                      <p className="ch-panel-desc">
                        Preferências de gráficos, áudio, câmera, iluminação e condução. Tudo é salvo
                        automaticamente.
                      </p>
                    </div>
                  </div>
                  <SettingsPanel settings={settings} />
                </>
              )}

              {panel === 'rivals' && <RivalsPanel npc={npc} />}

              {panel === 'howto' && <HowToPanel onPlay={onPlay} />}
            </main>
          )}
        </div>

        <footer className="ch-menu-foot">
          <span className="ch-foot-keys">
            <span>
              <Kbd tone="gold">Enter</Kbd> Iniciar corrida
            </span>
            {panel !== 'home' && (
              <span>
                <Kbd>Esc</Kbd> Voltar ao início
              </span>
            )}
          </span>
          <span className="ch-foot-summary">
            {compactHud
              ? `${activeMap.name} · ${CAR_LIST.length} carros`
              : `${activeMap.name} · ${CAR_LIST.length} carros · ${MAP_IDS.length} circuitos`}
          </span>
        </footer>
      </div>
    </div>
  );
}

export default GameMenu;
