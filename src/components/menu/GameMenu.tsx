import React from 'react';
import {
  Car,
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
import { CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';
import { MAPS, MAP_IDS, getActiveMapId } from '../../engine/world/mapDefs';
import { CircuitsPanel } from './CircuitsPanel';
import { GaragePanel } from './GaragePanel';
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
  const { timeStr, isNight } = settings.formatTimeOfDay(settings.currentTime);
  const effectiveVolume = settings.audioOn ? settings.volume : 0;
  const activeMap = MAPS[getActiveMapId()] ?? MAPS.coast;

  return (
    <div
      className="ch-ui ch-screen ch-menu"
      role="dialog"
      aria-modal="true"
      aria-label="Menu principal do Challenger"
    >
      <div className="ch-menu-scrim" aria-hidden="true" />

      <div className={`ch-menu-shell${panel === 'circuits' ? ' is-wide' : ''}`}>
        <header className="ch-brand-row">
          <div className="ch-brand">
            <span className="ch-brand-mark" aria-hidden="true">
              C
            </span>
            <div className="ch-brand-text">
              <span className="ch-brand-title">CHALLENGER</span>
              <span className="ch-brand-sub">Arcade Racing · R/T</span>
            </div>
          </div>
          <div className="ch-brand-meta">
            <span
              className="ch-chip is-gold ch-brand-circuit"
              title={`Circuito ativo: ${activeMap.name} · ${activeMap.subtitle}`}
            >
              <MapIcon size={13} aria-hidden="true" />
              <span className="ch-brand-circuit-name">{activeMap.name}</span>
            </span>
            <span className="ch-chip" title="Horário do dia na pista">
              {isNight ? <Moon size={13} /> : <Sun size={13} />} {timeStr}
            </span>
            <span className="ch-chip" title={`Volume ${effectiveVolume}%`}>
              {effectiveVolume === 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}{' '}
              {effectiveVolume}%
            </span>
          </div>
        </header>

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

        <main className="ch-panel" key={panel}>
          {panel === 'home' && (
            <div className="ch-hero">
              <span className="ch-kicker">
                <MapIcon size={12} aria-hidden="true" />
                Circuito: {activeMap.name} · 3 voltas · 4 rivais
              </span>
              <h1 className="ch-hero-title">Challenger</h1>
              <p className="ch-hero-sub">
                {' '}
                Muscle, hatch, buggy, clássico ou super-SUV: escolha o carro, encare quatro rivais de IA
                e dispute cada curva entre o pôr do sol e a madrugada. Circuito atual:{' '}
                <b>{activeMap.name}</b>.
              </p>

              <div className="ch-car-strip">
                <span
                  className="ch-swatch"
                  style={{ backgroundColor: spec.swatchHex }}
                  aria-hidden="true"
                />
                <div className="ch-car-strip-text">
                  <span className="ch-car-strip-name">{spec.name}</span>
                  <span className="ch-car-strip-sub">{spec.subtitle}</span>
                </div>
                <button
                  type="button"
                  className="ch-btn"
                  onClick={onCycleCar}
                  disabled={switchingCar}
                  aria-label={`Trocar carro (atual: ${spec.name})`}
                  title="Próximo carro (ciclo)"
                >
                  <Car /> {switchingCar ? 'Trocando…' : 'Trocar'}
                </button>
              </div>

              <button
                type="button"
                className="ch-btn ch-btn-primary ch-btn-xl"
                onClick={onPlay}
                aria-label="Jogar corrida rápida — ir para a grade de largada"
              >
                <Play />
                <span className="ch-btn-xl-text">
                  JOGAR
                  <span className="ch-btn-xl-sub">
                    Corrida rápida · {activeMap.name} · largada na grade
                  </span>
                </span>
                <Kbd tone="dark">Enter</Kbd>
              </button>

              <div className="ch-quick-grid">
                <button
                  type="button"
                  className="ch-quick-card"
                  onClick={() => onPanelChange('circuits')}
                  title={`Circuito atual: ${activeMap.name}`}
                >
                  <span className="ch-quick-icon">
                    <MapIcon />
                  </span>
                  <span className="ch-quick-text">
                    <span className="ch-quick-title">Circuitos</span>
                    <span className="ch-quick-desc">{MAP_IDS.length} circuitos disponíveis</span>
                  </span>
                </button>
                <button type="button" className="ch-quick-card" onClick={() => onPanelChange('garage')}>
                  <span className="ch-quick-icon">
                    <Car />
                  </span>
                  <span className="ch-quick-text">
                    <span className="ch-quick-title">Garagem</span>
                    <span className="ch-quick-desc">5 carros e especificações</span>
                  </span>
                </button>
                <button type="button" className="ch-quick-card" onClick={() => onPanelChange('settings')}>
                  <span className="ch-quick-icon">
                    <Settings />
                  </span>
                  <span className="ch-quick-text">
                    <span className="ch-quick-title">Ajustes</span>
                    <span className="ch-quick-desc">Gráficos, áudio, câmera, hora</span>
                  </span>
                </button>
                <button type="button" className="ch-quick-card" onClick={() => onPanelChange('rivals')}>
                  <span className="ch-quick-icon">
                    <Users />
                  </span>
                  <span className="ch-quick-text">
                    <span className="ch-quick-title">Rivais</span>
                    <span className="ch-quick-desc">Dificuldade da IA e tuning</span>
                  </span>
                </button>
                <button type="button" className="ch-quick-card" onClick={() => onPanelChange('howto')}>
                  <span className="ch-quick-icon">
                    <CircleHelp />
                  </span>
                  <span className="ch-quick-text">
                    <span className="ch-quick-title">Como Jogar</span>
                    <span className="ch-quick-desc">Objetivo e controles</span>
                  </span>
                </button>
              </div>
            </div>
          )}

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

        <footer className="ch-menu-foot">
          <span>
            <Kbd tone="gold">Enter</Kbd> Jogar
            {panel !== 'home' && (
              <span style={{ marginLeft: 10 }}>
                <Kbd>Esc</Kbd> Voltar ao início
              </span>
            )}
          </span>
          <span>{compactHud ? 'Challenger Arcade' : 'Challenger Arcade · 1970 R/T'}</span>
        </footer>
      </div>
    </div>
  );
}

export default GameMenu;
