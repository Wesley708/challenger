import React from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Monitor,
  Moon,
  SlidersHorizontal,
  Sun,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  GRAPHICS_QUALITY_OPTIONS,
  GRAPHICS_QUALITY_PRESETS,
  type GraphicsQualityId,
} from '../../engine/scene/graphicsQuality';
import type { DriveMode, SteeringControlMode, TransmissionMode } from '../../engine/vehicles/carMechanics';
import { CAMERA_LABELS, type SettingsBindings } from './types';
import { ControlsTable, Toggle } from './ui';

const TIME_PRESETS: { hour: number; label: string }[] = [
  { hour: 6, label: '06:00' },
  { hour: 12, label: '12:00' },
  { hour: 17.5, label: '17:30' },
  { hour: 22, label: '22:00' },
];

export function SettingsPanel({
  settings,
  showControls = true,
}: {
  settings: SettingsBindings;
  showControls?: boolean;
}) {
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
    currentTime,
    formatTimeOfDay,
    onSetTime,
    onAdjustTime,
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
    onOpenHandlingPanel,
  } = settings;

  const { timeStr, isNight } = formatTimeOfDay(currentTime);
  const resolvedId = resolvedGraphicsQuality ?? (graphicsQuality === 'auto' ? 'high' : graphicsQuality);
  const effectiveVolume = audioOn ? volume : 0;
  const timeFill = `${Math.max(0, Math.min(100, (currentTime / 24) * 100))}%`;

  return (
    <div className="ch-stack">
      {/* Gráficos */}
      <section className="ch-card" aria-label="Qualidade gráfica">
        <div className="ch-card-head">
          <span className="ch-card-title">
            <Monitor /> Qualidade gráfica
          </span>
          <span className="ch-chip is-gold">
            {graphicsQuality === 'auto'
              ? `AUTO · ${GRAPHICS_QUALITY_PRESETS[resolvedId].shortLabel}`
              : GRAPHICS_QUALITY_PRESETS[resolvedId].shortLabel}
          </span>
        </div>
        <div className="ch-grid-2" role="group" aria-label="Presets de qualidade gráfica">
          {GRAPHICS_QUALITY_OPTIONS.map((option) => {
            const active = graphicsQuality === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onChangeGraphicsQuality(option.id)}
                aria-pressed={active}
                title={option.description}
                className="ch-opt"
              >
                <span className="ch-opt-name">
                  {option.label}
                  {option.id === 'auto' && resolvedGraphicsQuality
                    ? ` (${GRAPHICS_QUALITY_PRESETS[resolvedGraphicsQuality].label})`
                    : ''}
                </span>
                <span className="ch-opt-desc">{option.description}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Áudio */}
      <section className="ch-card" aria-label="Áudio">
        <div className="ch-card-head">
          <span className="ch-card-title">
            <Volume2 /> Áudio
          </span>
          <span className="ch-chip">{effectiveVolume}%</span>
        </div>
        <div className="ch-row" style={{ gap: 10 }}>
          <button
            type="button"
            onClick={onToggleAudio}
            className="ch-icon-btn"
            aria-label={audioOn && volume > 0 ? 'Silenciar som' : 'Ativar som'}
            title={audioOn && volume > 0 ? 'Silenciar' : 'Ativar som'}
          >
            {!audioOn || volume === 0 ? <VolumeX /> : volume < 50 ? <Volume1 /> : <Volume2 />}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={effectiveVolume}
            aria-label={`Volume geral (${effectiveVolume}%)`}
            onChange={(e) => onChangeVolume(Number.parseInt(e.target.value, 10))}
            className="ch-range ch-grow"
            style={{ '--ch-fill': `${effectiveVolume}%` } as React.CSSProperties}
          />
          <span className="ch-mono" style={{ fontSize: 12, width: 38, textAlign: 'right', color: 'var(--ch-muted)' }}>
            {effectiveVolume}%
          </span>
        </div>
        <p className="ch-card-hint" style={{ marginTop: 6 }}>
          Motor, colisões, buzina e ambiente. Na corrida, use o scroll do mouse sobre o botão de som.
        </p>
      </section>

      {/* Câmera & Iluminação */}
      <section className="ch-card" aria-label="Câmera e iluminação">
        <div className="ch-card-head">
          <span className="ch-card-title">
            <Camera /> Câmera & iluminação
          </span>
          <span className="ch-chip is-gold">
            {isNight ? <Moon size={12} /> : <Sun size={12} />} {timeStr}
          </span>
        </div>
        <div className="ch-row is-wrap" style={{ marginBottom: 10 }}>
          <button
            type="button"
            onClick={onCycleCamera}
            className="ch-btn is-gold"
            aria-label={`Câmera padrão: ${CAMERA_LABELS[cameraPreset]} — trocar (C)`}
          >
            <Camera /> Câmera: {CAMERA_LABELS[cameraPreset]}
            <span className="ch-kbd is-dark">C</span>
          </button>
          <span className="ch-card-hint">
            {cameraPreset === 'studio' ? 'Vista lateral cinematográfica na largada.' : 'Aplicada ao entrar na pista.'}
          </span>
        </div>
        <div className="ch-row" style={{ gap: 10 }}>
          <span className="ch-card-title" style={{ minWidth: 66 }}>
            Hora
          </span>
          <input
            type="range"
            min={0}
            max={24}
            step={0.05}
            value={currentTime}
            aria-label="Horário do dia (00:00 a 24:00)"
            onChange={(e) => onSetTime(Number.parseFloat(e.target.value))}
            className="ch-range ch-grow"
            style={{ '--ch-fill': timeFill } as React.CSSProperties}
          />
          <span className="ch-mono" style={{ fontSize: 12, width: 44, textAlign: 'right', color: 'var(--ch-gold-hi)' }}>
            {timeStr}
          </span>
        </div>
        <div className="ch-row" style={{ marginTop: 8, gap: 6 }}>
          <div className="ch-grid-4 ch-grow">
            {TIME_PRESETS.map((p) => (
              <button
                key={p.hour}
                type="button"
                className="ch-opt is-pill"
                aria-pressed={Math.abs(currentTime - p.hour) < 0.06}
                onClick={() => onSetTime(p.hour)}
                aria-label={`Definir horário ${p.label}`}
              >
                <span className="ch-opt-name">{p.label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ch-icon-btn"
            onClick={() => onAdjustTime(-1)}
            aria-label="Diminuir 1 hora (Q)"
            title="−1h (Q)"
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className="ch-icon-btn"
            onClick={() => onAdjustTime(1)}
            aria-label="Aumentar 1 hora (E)"
            title="+1h (E)"
          >
            <ChevronRight />
          </button>
        </div>
      </section>

      {/* Condução */}
      <section className="ch-card" aria-label="Condução">
        <div className="ch-card-head">
          <span className="ch-card-title">
            <Gauge /> Condução
          </span>
        </div>
        <div className="ch-stack" style={{ gap: 9 }}>
          <div>
            <div className="ch-card-hint" style={{ marginBottom: 4 }}>
              Modo de condução <span className="ch-kbd">M</span>
            </div>
            <div className="ch-grid-3" role="group" aria-label="Modo de condução">
              {(
                [
                  ['normal', 'Normal'],
                  ['sport', 'Sport'],
                  ['drift', 'Drift'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className="ch-opt is-pill"
                  aria-pressed={driveMode === mode}
                  onClick={() => onChangeDriveMode(mode as DriveMode)}
                >
                  <span className="ch-opt-name">{label}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="ch-card-hint" style={{ marginBottom: 4 }}>
              Transmissão
            </div>
            <div className="ch-grid-2" role="group" aria-label="Transmissão">
              {(
                [
                  ['auto', 'Automática'],
                  ['manual', 'Manual (F / Z)'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className="ch-opt is-pill"
                  aria-pressed={transmissionMode === mode}
                  onClick={() => onChangeTransmissionMode(mode as TransmissionMode)}
                >
                  <span className="ch-opt-name">{label}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="ch-card-hint" style={{ marginBottom: 4 }}>
              Controle na tela (toque)
            </div>
            <div className="ch-grid-4" role="group" aria-label="Controle na tela">
              {(
                [
                  ['arrows', 'Setas'],
                  ['wheel', 'Volante'],
                  ['slider', 'Barra'],
                  ['gyro', 'Giro'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className="ch-opt is-pill"
                  aria-pressed={steeringMode === mode}
                  onClick={() => onChangeSteeringMode(mode as SteeringControlMode)}
                >
                  <span className="ch-opt-name">{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Sistema */}
      <section className="ch-card" aria-label="Sistema">
        <div className="ch-card-head">
          <span className="ch-card-title">
            <SlidersHorizontal /> Sistema
          </span>
        </div>
        <div className="ch-grid-2">
          <Toggle
            checked={showFps}
            onChange={onToggleFps}
            label="Mostrar FPS"
            ariaLabel="Mostrar contador de FPS"
          />
          <Toggle
            checked={isFullscreen}
            onChange={onToggleFullscreen}
            label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            ariaLabel={isFullscreen ? 'Sair da tela cheia' : 'Entrar em tela cheia'}
          />
        </div>
        <div className="ch-row" style={{ marginTop: 9, gap: 8 }}>
          <button type="button" className="ch-btn ch-grow" onClick={onOpenHandlingPanel}>
            <SlidersHorizontal /> Painel de dirigibilidade
          </button>
        </div>
        <p className="ch-card-hint" style={{ marginTop: 7 }}>
          Ajustes finos de suspensão, direção, câmbio, freio e aerodinâmica. Salvos automaticamente.
        </p>
      </section>

      {showControls && (
        <section className="ch-card" aria-label="Controles de teclado">
          <div className="ch-card-head">
            <span className="ch-card-title">Controles de teclado</span>
          </div>
          <ControlsTable />
        </section>
      )}
    </div>
  );
}
