import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Car,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Maximize,
  Menu,
  Minimize,
  Monitor,
  Moon,
  Sun,
  Users,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';
import {
  GRAPHICS_QUALITY_OPTIONS,
  GRAPHICS_QUALITY_PRESETS,
  type GraphicsQualityId,
  type ResolvedGraphicsQuality,
} from '../../engine/scene/graphicsQuality';
import { Kbd } from '../menu/ui';
import {
  type CarPhysicsEngineId,
  getCarPhysicsEngineMeta,
} from '../../engine/physics/vehiclePhysicsEngine';
import '../menu/challengerUI.css';

/* -------------------------------------------------------------------------- */
/*                     Topo-esquerda: status da corrida                       */
/* -------------------------------------------------------------------------- */

function fmtTime(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export interface RaceStatusCardProps {
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  lapTimeMs: number;
  bestLapMs: number | null;
  difficultyLabel: string;
  compact?: boolean;
}

export const RaceStatusCard = React.memo(function RaceStatusCard({
  position,
  totalRacers,
  lap,
  totalLaps,
  lapTimeMs,
  bestLapMs,
  difficultyLabel,
  compact = false,
}: RaceStatusCardProps) {
  return (
    <div
      className="ch-ui ch-status"
      role="group"
      aria-label={`Posição ${position} de ${totalRacers}, volta ${lap} de ${totalLaps}, tempo da volta ${fmtTime(lapTimeMs)}`}
    >
      <div className="ch-status-main">
        <div className="ch-status-pos">
          <span className="ch-status-pos-num">{position}</span>
          <span className="ch-status-pos-suffix">º</span>
          <span className="ch-status-pos-total">/{totalRacers}</span>
        </div>
        <span className="ch-status-divider" aria-hidden="true" />
        <div className="ch-status-col">
          <span className="ch-status-label">Volta</span>
          <span className="ch-status-value">
            {lap}
            <small>/{totalLaps}</small>
          </span>
        </div>
        <span className="ch-status-divider" aria-hidden="true" />
        <div className="ch-status-col">
          <span className="ch-status-label">Tempo</span>
          <span className="ch-status-value is-time">{fmtTime(lapTimeMs)}</span>
        </div>
        {!compact && bestLapMs !== null && (
          <>
            <span className="ch-status-divider" aria-hidden="true" />
            <div className="ch-status-col">
              <span className="ch-status-label">Melhor volta</span>
              <span className="ch-status-value is-gold">{fmtTime(bestLapMs)}</span>
            </div>
          </>
        )}
      </div>
      <div className="ch-status-foot">
        <span
          className="ch-chip is-gold"
          style={{ height: 21, padding: '0 8px', fontSize: 9.5, gap: 4 }}
          title="Ritmo atual dos rivais (mude em Pausa → Rivais)"
        >
          <Users size={11} /> {difficultyLabel}
        </span>
        <span
          style={{
            marginLeft: 'auto',
            fontFamily: 'var(--font-mono, monospace)',
            fontSize: 9,
            letterSpacing: '0.14em',
            color: 'var(--ch-dim)',
            textTransform: 'uppercase',
          }}
        >
          {position === 1 ? 'Liderando' : 'Em disputa'}
        </span>
      </div>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     Topo-direita: barra de ações do HUD                    */
/* -------------------------------------------------------------------------- */

export interface HudTopBarProps {
  compactHud: boolean;
  currentTime: number;
  formatTimeOfDay: (hour: number) => { timeStr: string; isNight: boolean };
  onSetTime: (hour: number) => void;
  onAdjustTime: (delta: number) => void;
  graphicsQuality: GraphicsQualityId;
  resolvedGraphicsQuality: ResolvedGraphicsQuality | null;
  onChangeGraphicsQuality: (quality: GraphicsQualityId) => void;
  physicsEngine: CarPhysicsEngineId;
  physicsHudVisible: boolean;
  onCyclePhysicsEngine: () => void;
  onOpenPhysicsTuning: () => void;
  selectedCarId: CarModelId;
  switchingCar: boolean;
  carHudVisible: boolean;
  onCycleCar: () => void;
  onCycleCamera: () => void;
  audioOn: boolean;
  volume: number;
  volumeHudVisible: boolean;
  onToggleAudio: () => void;
  muteBtnRef: React.RefObject<HTMLButtonElement | null>;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  showFps: boolean;
  fps: number;
  onOpenPause: () => void;
}

export const HudTopBar = React.memo(function HudTopBar({
  compactHud,
  currentTime,
  formatTimeOfDay,
  onSetTime,
  onAdjustTime,
  graphicsQuality,
  resolvedGraphicsQuality,
  onChangeGraphicsQuality,
  physicsEngine,
  physicsHudVisible,
  onCyclePhysicsEngine,
  onOpenPhysicsTuning,
  selectedCarId,
  switchingCar,
  carHudVisible,
  onCycleCar,
  onCycleCamera,
  audioOn,
  volume,
  volumeHudVisible,
  onToggleAudio,
  muteBtnRef,
  isFullscreen,
  onToggleFullscreen,
  showFps,
  fps,
  onOpenPause,
}: HudTopBarProps) {
  const [timeOpen, setTimeOpen] = useState(false);
  const [graphicsOpen, setGraphicsOpen] = useState(false);
  const timeWrapRef = useRef<HTMLDivElement | null>(null);
  const graphicsWrapRef = useRef<HTMLDivElement | null>(null);

  const { timeStr, isNight } = formatTimeOfDay(currentTime);
  const spec = CAR_SPECS[selectedCarId];
  const physicsMeta = getCarPhysicsEngineMeta(physicsEngine);
  const resolvedId: ResolvedGraphicsQuality =
    resolvedGraphicsQuality ?? (graphicsQuality === 'auto' ? 'high' : graphicsQuality);
  const activePresetLabel = GRAPHICS_QUALITY_PRESETS[resolvedId].shortLabel;
  const graphicsButtonText =
    graphicsQuality === 'auto' ? `AUTO·${activePresetLabel}` : activePresetLabel;

  useEffect(() => {
    if (!timeOpen && !graphicsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (timeOpen && timeWrapRef.current && !timeWrapRef.current.contains(target)) {
        setTimeOpen(false);
      }
      if (graphicsOpen && graphicsWrapRef.current && !graphicsWrapRef.current.contains(target)) {
        setGraphicsOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [timeOpen, graphicsOpen]);

  useEffect(() => {
    if (!timeOpen && !graphicsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setTimeOpen(false);
      setGraphicsOpen(false);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [timeOpen, graphicsOpen]);

  return (
    <div className="ch-ui ch-hud-topbar">
      <div className="ch-hud-pills" role="toolbar" aria-label="Ações rápidas da corrida">
        {/* Horário do dia */}
        <div ref={timeWrapRef} style={{ position: 'relative' }}>
          <button
            type="button"
            className="ch-hud-pill"
            onClick={() => {
              setTimeOpen((v) => !v);
              setGraphicsOpen(false);
            }}
            aria-label={`Horário do dia: ${timeStr} — ajustar (Q / E)`}
            aria-haspopup="dialog"
            aria-expanded={timeOpen}
            title={`Horário do dia: ${timeStr} (Q / E)`}
          >
            {isNight ? <Moon /> : <Sun />}
            {!compactHud && <span>{timeStr}</span>}
          </button>
          {timeOpen && (
            <div
              role="dialog"
              aria-label="Ciclo dia e noite"
              className="ch-popover is-right"
              style={{ width: 280 }}
            >
              <div className="ch-card-head" style={{ marginBottom: 8 }}>
                <span className="ch-card-title">Ciclo dia / noite</span>
                <span className="ch-chip is-gold" style={{ height: 24, fontSize: 10 }}>
                  {timeStr}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={0.05}
                value={currentTime}
                aria-label="Horário do dia (00:00 a 24:00)"
                onChange={(e) => onSetTime(Number.parseFloat(e.target.value))}
                className="ch-range"
                style={{ '--ch-fill': `${(currentTime / 24) * 100}%` } as React.CSSProperties}
              />
              <div className="ch-grid-4" style={{ marginTop: 8 }}>
                {[
                  { hour: 6, label: '06:00' },
                  { hour: 12, label: '12:00' },
                  { hour: 17.5, label: '17:30' },
                  { hour: 22, label: '22:00' },
                ].map((item) => (
                  <button
                    key={item.hour}
                    type="button"
                    className="ch-opt is-pill"
                    onClick={() => onSetTime(item.hour)}
                    aria-label={`Horário ${item.label}`}
                  >
                    <span className="ch-opt-name">{item.label}</span>
                  </button>
                ))}
              </div>
              <div className="ch-grid-2" style={{ marginTop: 8 }}>
                <button type="button" className="ch-btn" onClick={() => onAdjustTime(-1)}>
                  <ChevronLeft /> −1h <Kbd>Q</Kbd>
                </button>
                <button type="button" className="ch-btn" onClick={() => onAdjustTime(1)}>
                  +1h <Kbd>E</Kbd> <ChevronRight />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Qualidade gráfica */}
        <div ref={graphicsWrapRef} style={{ position: 'relative' }}>
          <button
            type="button"
            className="ch-hud-pill"
            onClick={() => {
              setGraphicsOpen((v) => !v);
              setTimeOpen(false);
            }}
            aria-label={`Qualidade gráfica: ${GRAPHICS_QUALITY_PRESETS[resolvedId].label} (tecla G)`}
            aria-haspopup="dialog"
            aria-expanded={graphicsOpen}
            title={`Gráficos: ${graphicsButtonText} (G)`}
          >
            <Monitor />
            {!compactHud && <span>{graphicsButtonText}</span>}
          </button>
          {graphicsOpen && (
            <div
              role="dialog"
              aria-label="Qualidade gráfica"
              className="ch-popover is-right"
              style={{ width: 286 }}
            >
              <div className="ch-card-head" style={{ marginBottom: 8 }}>
                <span className="ch-card-title">Qualidade gráfica</span>
                <span className="ch-chip is-gold" style={{ height: 24, fontSize: 10 }}>
                  {activePresetLabel}
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {GRAPHICS_QUALITY_OPTIONS.map((option) => {
                  const active = graphicsQuality === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => onChangeGraphicsQuality(option.id)}
                      aria-pressed={active}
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
              <p className="ch-card-hint" style={{ marginTop: 8 }}>
                Tecla <b style={{ color: 'var(--ch-text)' }}>G</b> alterna os presets. A resolução se ajusta
                sozinha para segurar o FPS.
              </p>
            </div>
          )}
        </div>

        {/* Alternar motor de física do carro em tempo real */}
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="ch-hud-pill"
            onClick={() => {
              setTimeOpen(false);
              setGraphicsOpen(false);
              onCyclePhysicsEngine();
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setTimeOpen(false);
              setGraphicsOpen(false);
              onOpenPhysicsTuning();
            }}
            aria-label={`Motor de física: ${physicsMeta.label} — clique para alternar, botão direito para configurar`}
            title={`Física: ${physicsMeta.label} — Clique: alternar · Botão direito: configurar este motor`}
            style={{
              borderColor: physicsEngine === 'arcade' ? undefined : physicsMeta.accentHex,
            }}
          >
            <Gauge style={{ color: physicsMeta.accentHex }} />
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                color: physicsEngine === 'arcade' ? undefined : physicsMeta.accentHex,
              }}
            >
              {physicsMeta.shortLabel}
              <span
                aria-hidden="true"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  background: physicsMeta.accentHex,
                  boxShadow: `0 0 8px ${physicsMeta.accentHex}`,
                }}
              />
            </span>
          </button>
          {physicsHudVisible && (
            <div
              className="ch-mini-toast"
              style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', whiteSpace: 'nowrap' }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  background: physicsMeta.accentHex,
                  border: '1px solid rgba(255,255,255,0.6)',
                }}
              />
              Física: {physicsMeta.label}
            </div>
          )}
        </div>

        <span className="ch-hud-pill-sep" aria-hidden="true" />

        {/* Trocar carro */}
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="ch-hud-pill is-icon"
            onClick={onCycleCar}
            disabled={switchingCar}
            aria-label={`Trocar carro (${spec.shortName})`}
            title={`Trocar carro: ${spec.name}`}
            style={{ position: 'relative' }}
          >
            <Car />
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                right: 4,
                bottom: 4,
                width: 8,
                height: 8,
                borderRadius: 999,
                background: spec.swatchHex,
                border: '1px solid rgba(255,255,255,0.85)',
              }}
            />
          </button>
          {carHudVisible && (
            <div
              className="ch-mini-toast"
              style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)' }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  background: spec.swatchHex,
                  border: '1px solid rgba(255,255,255,0.6)',
                }}
              />
              {switchingCar ? 'Trocando…' : spec.shortName}
            </div>
          )}
        </div>

        {/* Câmera */}
        <button
          type="button"
          className="ch-hud-pill is-icon"
          onClick={onCycleCamera}
          aria-label="Alternar câmera"
          title="Câmera (C)"
        >
          <Camera />
        </button>

        {/* Áudio */}
        <div style={{ position: 'relative' }}>
          <button
            ref={muteBtnRef}
            type="button"
            className="ch-hud-pill is-icon"
            onClick={onToggleAudio}
            aria-label={audioOn && volume > 0 ? `Silenciar som (volume ${volume}%)` : 'Ativar som'}
            title={
              audioOn && volume > 0
                ? `Som: ${volume}% (scroll para ajustar 0–100)`
                : 'Som desativado (scroll para aumentar 0–100)'
            }
          >
            {!audioOn || volume === 0 ? <VolumeX /> : volume < 50 ? <Volume1 /> : <Volume2 />}
          </button>
          {volumeHudVisible && (
            <div
              className="ch-vol-pop"
              style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)' }}
            >
              <span className="ch-mono" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--ch-text)' }}>
                {audioOn ? volume : 0}%
              </span>
              <span className="ch-vol-bar">
                <span style={{ width: `${audioOn ? volume : 0}%` }} />
              </span>
            </div>
          )}
        </div>

        {/* Tela cheia */}
        <button
          type="button"
          className="ch-hud-pill is-icon"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
        >
          {isFullscreen ? <Minimize /> : <Maximize />}
        </button>
      </div>

      {/* Chip de menu (abre a pausa) + FPS */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {showFps && (
          <div
            className={`ch-fps ${fps >= 50 ? 'is-good' : fps >= 30 ? 'is-mid' : 'is-bad'}`}
            aria-label={`${fps} quadros por segundo`}
          >
            <span className="ch-fps-num">{fps}</span>
            <span className="ch-fps-unit">FPS</span>
          </div>
        )}
        <button
          type="button"
          className="ch-hud-menu-chip"
          onClick={onOpenPause}
          aria-label="Abrir menu de pausa (Esc)"
          title="Menu · Pausa (Esc)"
        >
          <Menu /> {compactHud ? 'Menu' : 'Menu'}
          {!compactHud && <Kbd tone="dark">Esc</Kbd>}
        </button>
      </div>
    </div>
  );
});

/* -------------------------------------------------------------------------- */
/*                     Dica de atalhos (rodapé, discreta)                     */
/* -------------------------------------------------------------------------- */

export const ShortcutHint = React.memo(function ShortcutHint() {
  return (
    <div className="ch-ui ch-hint-bar" aria-hidden="true">
      <span>
        <Kbd>C</Kbd> Câmera
      </span>
      <span>
        <Kbd>M</Kbd> Modo
      </span>
      <span>
        <Kbd>U</Kbd> Recuperar
      </span>
      <span>
        <Kbd>B</Kbd> Buzina
      </span>
      <span>
        <Kbd>L</Kbd> Faróis
      </span>
      <span>
        <Kbd>Q</Kbd>/<Kbd>E</Kbd> Hora
      </span>
      <span>
        <Kbd>Esc</Kbd> Menu
      </span>
    </div>
  );
});
