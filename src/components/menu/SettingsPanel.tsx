import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import {
  Camera,
  ChevronLeft,
  Gauge,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  SlidersHorizontal,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameButton, GamePanel } from '../ui';
import {
  GRAPHICS_QUALITY_OPTIONS,
  GRAPHICS_QUALITY_PRESETS,
} from '../../engine/scene/graphicsQuality';
import type { DriveMode, SteeringControlMode, TransmissionMode } from '../../engine/vehicles/carMechanics';
import { CAMERA_LABELS, type SettingsBindings } from './types';

export interface SettingsPanelProps {
  settings: SettingsBindings;
  onBack?: () => void;
  /** `true` quando renderizado dentro da Pausa (sem cabeçalho/rodapé de tela). */
  embedded?: boolean;
  /** @deprecated mantido apenas para compatibilidade com chamadas antigas; ignorado. */
  showControls?: boolean;
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  title?: string;
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  testIdPrefix,
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  testIdPrefix: string;
}) {
  return (
    <div className="cr-seg" role="group" aria-label={ariaLabel}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            className="cr-seg__btn"
            aria-pressed={active}
            title={option.title}
            data-testid={`${testIdPrefix}-${option.value}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <span className="cr-field-label">{children}</span>;
}

export function SettingsPanel({
  settings,
  onBack,
  embedded = false,
}: SettingsPanelProps) {
  const {
    graphicsQuality,
    resolvedGraphicsQuality,
    onChangeGraphicsQuality,
    volume,
    audioOn,
    onChangeVolume,
    onToggleAudio,
    showFps,
    onToggleFps,
    cameraPreset,
    onCycleCamera,
    driveMode,
    transmissionMode,
    steeringMode,
    onChangeDriveMode,
    onChangeTransmissionMode,
    onChangeSteeringMode,
    isFullscreen,
    onToggleFullscreen,
  } = settings;

  const panelRef = useRef<HTMLDivElement>(null);
  const resolvedId =
    resolvedGraphicsQuality ?? (graphicsQuality === 'auto' ? 'high' : graphicsQuality);
  const resolvedLabel = GRAPHICS_QUALITY_PRESETS[resolvedId].label;
  const effectiveVolume = audioOn ? volume : 0;
  const muted = !audioOn || volume === 0;

  // Foco inicial no primeiro controle da tela (apenas quando não está embutido na Pausa).
  useEffect(() => {
    if (embedded) return;
    const raf = window.requestAnimationFrame(() => {
      panelRef.current
        ?.querySelector<HTMLElement>('[data-testid="settings-quality-auto"]')
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [embedded]);

  const content = (
    <div className="cr-settings__grid">
      <GamePanel
        as="section"
        className="cr-settings__card cr-settings__card--graphics"
        title="GRÁFICOS"
        icon={<Monitor size={18} />}
        accent="accent"
        padding="md"
        data-settings-section="graficos"
        data-testid="settings-section-graficos"
        actions={
          <span className="ui-badge cr-settings__chip">
            {graphicsQuality === 'auto' ? `AUTO · ${resolvedLabel}` : resolvedLabel}
          </span>
        }
      >
        <div className="cr-seg cr-seg--wrap" role="group" aria-label="Qualidade gráfica">
          {GRAPHICS_QUALITY_OPTIONS.map((option) => {
            const active = graphicsQuality === option.id;
            const label = option.id === 'auto' ? 'Auto' : option.label;
            return (
              <button
                key={option.id}
                type="button"
                className="cr-seg__btn"
                aria-pressed={active}
                title={option.description}
                data-testid={`settings-quality-${option.id}`}
                onClick={() => onChangeGraphicsQuality(option.id)}
              >
                {label}
              </button>
            );
          })}
        </div>
      </GamePanel>

      <GamePanel
        as="section"
        className="cr-settings__card cr-settings__card--audio"
        title="ÁUDIO"
        icon={<Volume2 size={18} />}
        accent="steel"
        padding="md"
        data-settings-section="audio"
        data-testid="settings-section-audio"
        actions={<span className="ui-badge cr-settings__chip">{effectiveVolume}%</span>}
      >
        <div className="cr-audio-row">
          <button
            type="button"
            className="cr-icon-btn cr-audio-row__mute"
            onClick={onToggleAudio}
            aria-label={muted ? 'Ativar som' : 'Silenciar som'}
            aria-pressed={!muted}
            title={muted ? 'Ativar som' : 'Silenciar'}
            data-testid="settings-mute"
          >
            {muted ? (
              <VolumeX size={19} aria-hidden="true" />
            ) : volume < 50 ? (
              <Volume1 size={19} aria-hidden="true" />
            ) : (
              <Volume2 size={19} aria-hidden="true" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={effectiveVolume}
            aria-label={`Volume geral (${effectiveVolume}%)`}
            onChange={(event) => onChangeVolume(Number.parseInt(event.target.value, 10))}
            className="cr-range cr-grow"
            data-testid="settings-volume"
            style={{ '--cr-fill': `${effectiveVolume}%` } as CSSProperties}
          />
          <span className="cr-audio-row__value" aria-hidden="true">
            {effectiveVolume}%
          </span>
        </div>
      </GamePanel>

      <GamePanel
        as="section"
        className="cr-settings__card cr-settings__card--controls"
        title="CONTROLES"
        icon={<Gauge size={18} />}
        accent="accent"
        padding="md"
        data-settings-section="controles"
        data-testid="settings-section-controles"
      >
        <div className="cr-field">
          <SectionLabel>Modo de condução</SectionLabel>
          <Segmented<DriveMode>
            ariaLabel="Modo de condução"
            testIdPrefix="settings-drive"
            value={driveMode}
            onChange={onChangeDriveMode}
            options={[
              { value: 'normal', label: 'Normal' },
              { value: 'sport', label: 'Sport' },
              { value: 'drift', label: 'Drift' },
            ]}
          />
        </div>

        <div className="cr-field">
          <SectionLabel>
            Câmbio <span className="cr-field-note">Marchas: F / Z</span>
          </SectionLabel>
          <Segmented<TransmissionMode>
            ariaLabel="Câmbio"
            testIdPrefix="settings-transmission"
            value={transmissionMode}
            onChange={onChangeTransmissionMode}
            options={[
              { value: 'auto', label: 'Automático' },
              { value: 'manual', label: 'Manual' },
            ]}
          />
        </div>

        <div className="cr-field">
          <SectionLabel>Controle na tela</SectionLabel>
          <Segmented<SteeringControlMode>
            ariaLabel="Controle na tela"
            testIdPrefix="settings-steering"
            value={steeringMode}
            onChange={onChangeSteeringMode}
            options={[
              { value: 'arrows', label: 'Setas' },
              { value: 'wheel', label: 'Volante' },
              { value: 'slider', label: 'Barra' },
              { value: 'gyro', label: 'Giro' },
            ]}
          />
        </div>
      </GamePanel>

      <GamePanel
        as="section"
        className="cr-settings__card cr-settings__card--camera"
        title="CÂMERA"
        icon={<Camera size={18} />}
        accent="steel"
        padding="md"
        data-settings-section="camera"
        data-testid="settings-section-camera"
      >
        <div className="cr-camera-row">
          <div className="cr-camera-row__current">
            <span className="cr-field-label">Câmera padrão</span>
            <span className="cr-camera-row__value">{CAMERA_LABELS[cameraPreset]}</span>
          </div>
          <GameButton
            variant="default"
            size="md"
            icon={<RefreshCw size={16} />}
            kbd="C"
            onClick={onCycleCamera}
            data-testid="settings-cycle-camera"
            aria-label={`Câmera padrão: ${CAMERA_LABELS[cameraPreset]} — trocar (C)`}
          >
            Trocar
          </GameButton>
        </div>
      </GamePanel>

      <GamePanel
        as="section"
        className="cr-settings__card cr-settings__card--system"
        title="SISTEMA"
        icon={<SlidersHorizontal size={18} />}
        accent="none"
        padding="md"
        data-settings-section="sistema"
        data-testid="settings-section-sistema"
      >
        <button
          type="button"
          role="switch"
          aria-checked={showFps}
          className={`cr-toggle-row${showFps ? ' is-on' : ''}`}
          onClick={onToggleFps}
          data-testid="settings-fps-toggle"
          aria-label="Mostrar FPS"
        >
          <span className="cr-toggle-row__label">Mostrar FPS</span>
          <span className={`cr-toggle${showFps ? ' is-on' : ''}`} aria-hidden="true">
            <span className="cr-toggle__knob" />
          </span>
        </button>
      </GamePanel>
    </div>
  );

  if (embedded) {
    return (
      <div
        className="cr-settings cr-settings--embedded"
        data-testid="settings-panel"
      >
        {content}
      </div>
    );
  }

  return (
    <div ref={panelRef} className="cr-page cr-settings-page" data-testid="settings-panel">
      <div className="cr-page__inner cr-settings">
        <header className="cr-page__head">
          <div className="cr-page__head-left">
            {onBack ? (
              <GameButton
                variant="ghost"
                size="md"
                icon={<ChevronLeft size={18} />}
                onClick={onBack}
                data-testid="back-btn"
              >
                Voltar
              </GameButton>
            ) : null}
            <h1 className="cr-page__title">AJUSTES</h1>
          </div>
          <div className="cr-page__head-right">
            <button
              type="button"
              className="cr-icon-btn"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              data-testid="settings-fullscreen"
            >
              {isFullscreen ? (
                <Minimize2 size={18} aria-hidden="true" />
              ) : (
                <Maximize2 size={18} aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <div className="cr-page__body">{content}</div>

        <footer className="cr-page__foot cr-settings__foot">
          <span className="cr-page__foot-note">Salvo automaticamente</span>
        </footer>
      </div>
    </div>
  );
}

export default SettingsPanel;
