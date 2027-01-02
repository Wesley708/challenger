import { useCallback, useEffect, useRef, useState } from 'react';
import type { CarModelId } from '../../engine/vehicles/carMechanics';
import type { CarClassId } from '../../engine/vehicles/carClasses';
import type { ChampionshipState } from '../../engine/race/championship';
import type { MapId } from '../../engine/world/mapDefs';
import { ClassesPanel } from './ClassesPanel';
import { DevPanel } from './DevPanel';
import { GaragePanel } from './GaragePanel';
import { HelpPanel } from './HelpPanel';
import { HomeScreen } from './HomeScreen';
import { QuickRaceSheet } from './QuickRaceSheet';
import { SettingsPanel } from './SettingsPanel';
import type { DevTab, HelpTab, MenuPanel, NpcBindings, SettingsBindings } from './types';
import { useMenuNavigation } from './useMenuNavigation';
// CSS base legado (tokens ch-*, loading, ch-fps, minimapa e painéis de Circuitos/Rivais do DEV).
import './classicRacingUI.css';
import './menuShell.css';

export interface GameMenuProps {
  panel: MenuPanel;
  onPanelChange: (panel: MenuPanel) => void;
  // Home / corrida rápida / garagem
  onPlay: () => void;
  selectedCarId: CarModelId;
  switchingCar: boolean;
  onCycleCar: () => void;
  onSelectCar: (id: CarModelId) => void;
  paintHex: string | null;
  paintSupported: boolean;
  onPickPaint: (hex: string) => void;
  onResetPaint: () => void;
  quickMapId: MapId;
  onSelectQuickMap: (id: MapId) => void;
  // Campeonato
  championship: ChampionshipState | null;
  applyingChampionship: boolean;
  initialClassId: CarClassId | null;
  onOpenChampionship: (classId: CarClassId) => void;
  onStartChampionship: (
    classId: CarClassId,
    carId: CarModelId,
    preview?: ChampionshipState,
  ) => void;
  onContinueChampionship: () => void;
  onAbandonChampionship: () => void;
  // Ajustes / Dev / Ajuda
  settings: SettingsBindings;
  npc: NpcBindings;
  compactHud: boolean;
  devMode: boolean;
  onToggleDevMode: () => void;
  helpTab: HelpTab;
  onOpenHelp: (tab?: HelpTab) => void;
  onCloseHelp: () => void;
  /** Aba atual do painel DEV (controlada pelo App; opcional). */
  devTab?: DevTab;
  onDevTabChange?: (tab: DevTab) => void;
}

export function GameMenu({
  panel,
  onPanelChange,
  onPlay,
  selectedCarId,
  switchingCar,
  onCycleCar,
  onSelectCar,
  paintHex,
  paintSupported,
  onPickPaint,
  onResetPaint,
  quickMapId,
  onSelectQuickMap,
  championship,
  applyingChampionship,
  initialClassId,
  onOpenChampionship,
  onStartChampionship,
  onContinueChampionship,
  onAbandonChampionship,
  settings,
  npc,
  compactHud,
  devMode,
  onToggleDevMode,
  helpTab,
  onOpenHelp,
  onCloseHelp,
  devTab,
  onDevTabChange,
}: GameMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [internalDevTab, setInternalDevTab] = useState<DevTab>('circuits');

  const effectivePanel: MenuPanel = panel === 'dev' && !devMode ? 'home' : panel;
  const activeDevTab = devTab ?? internalDevTab;
  const handleDevTabChange = useCallback(
    (tab: DevTab) => {
      if (devTab === undefined) setInternalDevTab(tab);
      onDevTabChange?.(tab);
    },
    [devTab, onDevTabChange],
  );

  // Se o modo DEV for desligado enquanto a tela DEV está aberta, volta para a Home.
  useEffect(() => {
    if (panel === 'dev' && !devMode) {
      onPanelChange('home');
    }
  }, [panel, devMode, onPanelChange]);

  const handleOpenQuick = useCallback(() => setQuickOpen(true), []);
  const handleCloseQuick = useCallback(() => setQuickOpen(false), []);
  const handleLaunchQuick = useCallback(() => {
    setQuickOpen(false);
    onPlay();
  }, [onPlay]);

  const handleEscape = useCallback(() => {
    if (quickOpen) {
      setQuickOpen(false);
      return;
    }
    if (effectivePanel === 'help') {
      onCloseHelp();
      return;
    }
    if (effectivePanel !== 'home') {
      onPanelChange('home');
    }
  }, [quickOpen, effectivePanel, onCloseHelp, onPanelChange]);

  useMenuNavigation(rootRef, {
    enabled: true,
    onEscape: handleEscape,
    gamepad: true,
  });

  const classesPanelProps = {
    selectedCarId,
    switchingCar,
    onSelectCar,
    championship,
    applyingChampionship,
    initialClassId,
    onStartChampionship,
    onContinueChampionship,
    onAbandonChampionship,
    onBack: () => onPanelChange('home'),
  };

  const garagePanelProps = {
    selectedCarId,
    switchingCar,
    onCycleCar,
    onSelectCar,
    onPlay,
    paintHex,
    paintSupported,
    onPickPaint,
    onResetPaint,
    onBack: () => onPanelChange('home'),
  };

  return (
    <div
      ref={rootRef}
      className={`ui-shell ui-shell--overlay cr-shell cr-shell--${effectivePanel}`}
      role="dialog"
      aria-modal="true"
      aria-label="Menu principal do Classic Racing"
      data-panel={effectivePanel}
    >
      <div className="cr-shell__scrim" aria-hidden="true" />

      {effectivePanel === 'home' ? (
        <HomeScreen
          selectedCarId={selectedCarId}
          switchingCar={switchingCar}
          championship={championship}
          quickMapId={quickMapId}
          onOpenChampionship={onOpenChampionship}
          onOpenQuick={handleOpenQuick}
          onOpenGarage={() => onPanelChange('garage')}
          onOpenSettings={() => onPanelChange('settings')}
          onOpenHelp={onOpenHelp}
          onOpenDev={() => onPanelChange('dev')}
          devMode={devMode}
          onGoHome={() => onPanelChange('home')}
          isFullscreen={settings.isFullscreen}
          onToggleFullscreen={settings.onToggleFullscreen}
          compactHud={compactHud}
        />
      ) : (
        <div className={`cr-panel-stage cr-panel-stage--${effectivePanel}`}>
          {effectivePanel === 'classes' && <ClassesPanel {...classesPanelProps} />}

          {effectivePanel === 'garage' && <GaragePanel {...garagePanelProps} />}

          {effectivePanel === 'settings' && (
            <SettingsPanel settings={settings} onBack={() => onPanelChange('home')} />
          )}

          {effectivePanel === 'help' && (
            <HelpPanel
              tab={helpTab}
              onSelectTab={(tab) => onOpenHelp(tab)}
              onBack={onCloseHelp}
            />
          )}

          {effectivePanel === 'dev' && devMode && (
            <DevPanel
              tab={activeDevTab}
              onTabChange={handleDevTabChange}
              onBack={() => onPanelChange('home')}
              settings={settings}
              npc={npc}
              onToggleDevMode={onToggleDevMode}
            />
          )}
        </div>
      )}

      <QuickRaceSheet
        open={quickOpen}
        selectedCarId={selectedCarId}
        activeMapId={quickMapId}
        switchingCar={switchingCar}
        onSelectMap={onSelectQuickMap}
        onLaunch={handleLaunchQuick}
        onClose={handleCloseQuick}
      />
    </div>
  );
}

export default GameMenu;
