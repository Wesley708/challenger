import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, Play, RotateCcw } from 'lucide-react';
import { CAR_LIST, CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';
import {
  CAR_CLASSES,
  CARS_BY_CLASS,
  getCarClass,
  getCarRankingEntry,
  type CarClassId,
} from '../../engine/vehicles/carClasses';
import { MAPS, getActiveMapId } from '../../engine/world/mapDefs';
import { GameButton, GamePanel, StatBar } from '../ui';
import './garage.css';

export const PAINT_PALETTE: ReadonlyArray<{ name: string; hex: string }> = [
  { name: 'Vermelho Racing', hex: '#c81e1e' },
  { name: 'Laranja Sunset', hex: '#e8590c' },
  { name: 'Amarelo Giallo', hex: '#e6b800' },
  { name: 'Verde British', hex: '#1f6b4a' },
  { name: 'Verde Militar', hex: '#4a5d3a' },
  { name: 'Azul Elétrico', hex: '#1d4fae' },
  { name: 'Azul Ciano', hex: '#0e7490' },
  { name: 'Roxo Midnight', hex: '#5b2c8d' },
  { name: 'Branco Perolado', hex: '#e8e8e8' },
  { name: 'Prata Metálico', hex: '#b8c0c8' },
  { name: 'Cinza Nardo', hex: '#6b7075' },
  { name: 'Preto Onyx', hex: '#14171c' },
];

const PROFILE_LABELS: Record<string, string> = {
  v8_muscle: 'V8 Muscle',
  turbo_hatch: 'Turbo Hatch',
  buggy_offroad: 'Off-road V8',
  flat6_sport: 'Esportivo',
  rally_turbo: 'Turbo Rally',
  flat4_classic: 'Flat-4 Clássico',
};

export function getCarDerivedSpecs(carId: CarModelId) {
  const spec = CAR_SPECS[carId];
  const topSpeedKmh = Math.round(spec.gearMaxSpeeds[spec.gearMaxSpeeds.length - 1] * 3.6);
  const latG = (spec.peakLatAccel.sport / 9.81).toFixed(2).replace('.', ',');
  return {
    topSpeedKmh,
    gears: spec.gearRatios.length,
    latG,
    massKg: spec.mass,
    wheelbaseM: spec.wheelbase.toFixed(2).replace('.', ','),
    profile: PROFILE_LABELS[spec.torqueProfile] ?? spec.torqueProfile,
    maxSteerDeg: Math.round(spec.maxSteerDeg),
  };
}

export interface GaragePanelProps {
  selectedCarId: CarModelId;
  switchingCar: boolean;
  onCycleCar: () => void;
  onSelectCar: (id: CarModelId) => void;
  onPlay: () => void;
  paintHex?: string | null;
  paintSupported?: boolean;
  onPickPaint?: (hex: string) => void;
  onResetPaint?: () => void;
  onBack?: () => void;
}

type GarageFilter = 'all' | CarClassId;

const FILTERS: ReadonlyArray<{ id: GarageFilter; label: string; testId: string }> = [
  { id: 'all', label: 'TODAS', testId: 'all' },
  { id: 'A', label: 'A', testId: 'A' },
  { id: 'B', label: 'B', testId: 'B' },
  { id: 'C', label: 'C', testId: 'C' },
];

const STAT_DEFS = [
  { key: 'speed', label: 'Velocidade', scoreKey: 'speed' },
  { key: 'accel', label: 'Aceleração', scoreKey: 'accel' },
  { key: 'grip', label: 'Aderência', scoreKey: 'grip' },
  { key: 'agility', label: 'Agilidade', scoreKey: 'agility' },
  { key: 'launch', label: 'Largada', scoreKey: 'launch' },
  { key: 'offroad', label: 'Fora de pista', scoreKey: 'offRoad' },
] as const;

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function filterCount(filter: GarageFilter): number {
  return filter === 'all' ? CAR_LIST.length : CARS_BY_CLASS[filter].length;
}

export function GaragePanel({
  selectedCarId,
  switchingCar,
  onCycleCar,
  onSelectCar,
  onPlay,
  paintHex = null,
  paintSupported = true,
  onPickPaint,
  onResetPaint,
  onBack,
}: GaragePanelProps) {
  const [filter, setFilter] = useState<GarageFilter>('all');
  const [query, setQuery] = useState('');
  const lastByClassRef = useRef<Partial<Record<CarClassId, CarModelId>>>({});
  const pendingSelectRef = useRef<CarModelId | null>(null);

  const spec = CAR_SPECS[selectedCarId];
  const derived = getCarDerivedSpecs(selectedCarId);
  const carClass = getCarClass(selectedCarId);
  const classMeta = CAR_CLASSES[carClass];
  const ranking = getCarRankingEntry(selectedCarId);
  const activeMapName = MAPS[getActiveMapId()]?.name ?? MAPS.coast.name;

  useEffect(() => {
    lastByClassRef.current[getCarClass(selectedCarId)] = selectedCarId;
  }, [selectedCarId]);

  const filteredCars = useMemo(() => {
    const byClass =
      filter === 'all'
        ? CAR_LIST
        : CAR_LIST.filter((car) => getCarClass(car.id) === filter);
    const q = normalizeSearch(query.trim());
    if (!q) return byClass;
    return byClass.filter((car) =>
      normalizeSearch(`${car.name} ${car.shortName} ${car.id}`).includes(q),
    );
  }, [filter, query]);

  // Mantém lista e carro exibido coerentes ao filtrar por classe e aplica
  // seleções feitas durante o carregamento (switchingCar) assim que possível.
  useEffect(() => {
    if (switchingCar) return;
    let target: CarModelId | null = pendingSelectRef.current;
    if (
      !target &&
      filter !== 'all' &&
      !query.trim() &&
      getCarClass(selectedCarId) !== filter
    ) {
      target = lastByClassRef.current[filter] ?? CARS_BY_CLASS[filter][0] ?? null;
    }
    if (target === selectedCarId) {
      pendingSelectRef.current = null;
      return;
    }
    if (target) {
      pendingSelectRef.current = null;
      onSelectCar(target);
    }
  }, [filter, switchingCar, selectedCarId, query, onSelectCar]);

  const handleSelect = (id: CarModelId) => {
    lastByClassRef.current[getCarClass(id)] = id;
    if (id === selectedCarId) {
      pendingSelectRef.current = null;
      return;
    }
    if (switchingCar) {
      pendingSelectRef.current = id;
      return;
    }
    pendingSelectRef.current = null;
    onSelectCar(id);
  };

  const handleFilter = (next: GarageFilter) => {
    setFilter(next);
    if (next === 'all') return;
    if (getCarClass(selectedCarId) !== next) {
      const target = lastByClassRef.current[next] ?? CARS_BY_CLASS[next][0];
      if (target) handleSelect(target);
    }
  };

  const cycleInList = (direction: -1 | 1) => {
    if (switchingCar) return;
    if (filter === 'all') {
      onCycleCar();
      return;
    }
    const list = filteredCars.length > 0 ? filteredCars : CAR_LIST.filter((c) => getCarClass(c.id) === filter);
    if (list.length === 0) return;
    const currentIndex = list.findIndex((car) => car.id === selectedCarId);
    const nextIndex =
      currentIndex === -1
        ? direction > 0
          ? 0
          : list.length - 1
        : (currentIndex + direction + list.length) % list.length;
    const next = list[nextIndex];
    if (next) handleSelect(next.id);
  };

  const paintValue = (paintHex ?? spec.swatchHex).toLowerCase();

  return (
    <div
      className="gr-root"
      data-testid="garage-panel"
      style={
        {
          '--gr-class-color': classMeta.color,
          '--gr-class-soft': classMeta.softColor,
        } as CSSProperties
      }
    >
      <header className="gr-head">
        <GameButton
          variant="ghost"
          size="sm"
          className="ui-back gr-back"
          onClick={() => onBack?.()}
          data-testid="back-btn"
        >
          VOLTAR
        </GameButton>
        <h1 className="gr-title">GARAGEM</h1>
      </header>

      <div className="gr-grid">
        <GamePanel
          as="aside"
          className="gr-panel gr-left"
          padding="none"
          accent="accent"
          rail
          aria-label="Lista de carros"
        >
          <div className="gr-left-inner">
            <div className="gr-left-head">
              <div className="gr-left-top">
                <span className="ui-label ui-label--accent">CARROS</span>
                <div className="gr-arrows">
                  <GameButton
                    variant="ghost"
                    size="sm"
                    iconOnly
                    icon={<ChevronLeft size={18} />}
                    aria-label="Carro anterior"
                    title="Carro anterior"
                    onClick={() => cycleInList(-1)}
                    disabled={switchingCar}
                    data-testid="garage-prev"
                  />
                  <GameButton
                    variant="ghost"
                    size="sm"
                    iconOnly
                    icon={<ChevronRight size={18} />}
                    aria-label="Próximo carro"
                    title="Próximo carro"
                    onClick={() => cycleInList(1)}
                    disabled={switchingCar}
                    data-testid="garage-next"
                  />
                </div>
              </div>

              <div className="gr-filters" role="group" aria-label="Filtrar por classe">
                {FILTERS.map((item) => {
                  const active = filter === item.id;
                  const count = filterCount(item.id);
                  const aria =
                    item.id === 'all'
                      ? `Todas as classes, ${count} carros`
                      : `Classe ${item.id}, ${count} carros`;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`gr-filter is-${item.id}${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      aria-label={aria}
                      onClick={() => handleFilter(item.id)}
                      data-testid={`garage-class-filter-${item.testId}`}
                    >
                      <span className="gr-filter-label">{item.label}</span>
                      <span className="gr-filter-count">{count}</span>
                    </button>
                  );
                })}
              </div>

              <input
                type="search"
                className="gr-search"
                placeholder="Buscar carro"
                aria-label="Buscar carro"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                spellCheck={false}
                autoComplete="off"
                data-testid="garage-search"
              />
            </div>

            <div className="gr-list" role="group" aria-label="Carros disponíveis">
              {filteredCars.map((car) => {
                const id = car.id as CarModelId;
                const cls = getCarClass(id);
                const entry = getCarRankingEntry(id);
                const active = id === selectedCarId;
                // A tinta aplicada só é conhecida para o carro selecionado (paintHex por carro no App);
                // nos demais, mantém o swatch de fábrica.
                const dotColor =
                  active && paintSupported && paintHex ? paintHex : car.swatchHex;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`gr-car-row${active ? ' is-active' : ''} is-${cls}`}
                    aria-pressed={active}
                    aria-label={`${car.name} — Classe ${cls}, ${entry.position}º no ranking`}
                    title={`${car.name} · ${car.subtitle}`}
                    data-car-id={id}
                    data-car-class={cls}
                    data-testid={`garage-car-row-${id}`}
                    onClick={() => handleSelect(id)}
                  >
                    <span
                      className="gr-car-swatch"
                      style={{ backgroundColor: dotColor }}
                      aria-hidden="true"
                    />
                    <span className="gr-car-name">{car.shortName}</span>
                    <span className="gr-car-rank">
                      #{entry.position} · {entry.index.toFixed(1)}
                    </span>
                    <span className={`gr-class-letter is-${cls}`} aria-hidden="true">
                      {cls}
                    </span>
                  </button>
                );
              })}
              {filteredCars.length === 0 && (
                <p className="gr-list-empty" role="status">
                  Nenhum carro encontrado
                </p>
              )}
            </div>
          </div>
        </GamePanel>

        <div className="gr-center" aria-hidden="true" />

        <GamePanel
          as="aside"
          className="gr-panel gr-right"
          padding="none"
          accent="accent"
          aria-label="Detalhes do carro"
          footer={
            <GameButton
              variant="primary"
              size="lg"
              block
              className="gr-play"
              icon={<Play size={18} fill="currentColor" />}
              onClick={onPlay}
              disabled={switchingCar}
              data-testid="garage-play-btn"
            >
              <span className="gr-play-text">
                <span className="gr-play-label">JOGAR</span>
                <span className="gr-play-sub">
                  {switchingCar ? 'CARREGANDO…' : `Corrida rápida · ${activeMapName}`}
                </span>
              </span>
            </GameButton>
          }
        >
          <div className={`gr-right-body${switchingCar ? ' is-loading' : ''}`}>
            <header className="gr-hero">
              <span
                className="gr-hero-swatch"
                data-testid="garage-hero-swatch"
                style={{ backgroundColor: paintHex ?? spec.swatchHex }}
                aria-hidden="true"
              />
              <div className="gr-hero-text">
                <div className="gr-hero-name-row">
                  <h2 className="gr-name" data-testid="garage-name">
                    {spec.name}
                  </h2>
                  <span
                    className={`gr-class-badge is-${carClass}`}
                    data-testid="garage-class-badge"
                    data-car-class={carClass}
                    title={`${classMeta.label} · ${classMeta.name}`}
                  >
                    <span className="gr-class-badge-letter" aria-hidden="true">
                      {carClass}
                    </span>
                    Classe {carClass}
                  </span>
                </div>
                {switchingCar ? (
                  <span className="gr-loading" data-testid="garage-loading" role="status">
                    CARREGANDO…
                  </span>
                ) : (
                  <p className="gr-subtitle">{spec.subtitle}</p>
                )}
                <div className="gr-meta">
                  <span className="ui-mono">#{ranking.position}</span> no ranking · índice{' '}
                  <span className="ui-mono">{ranking.index.toFixed(1)}</span>
                </div>
              </div>
            </header>

            <div className="gr-numbers">
              <div className="gr-number">
                <span className="gr-number-label">Velocidade máx.</span>
                <span className="gr-number-value">
                  {derived.topSpeedKmh}
                  <small>km/h</small>
                </span>
              </div>
              <div className="gr-number">
                <span className="gr-number-label">0–160 km/h</span>
                <span className="gr-number-value">
                  {ranking.zeroTo160Sec.toFixed(2).replace('.', ',')}
                  <small>s</small>
                </span>
              </div>
              <div className="gr-number">
                <span className="gr-number-label">Peso</span>
                <span className="gr-number-value">
                  {derived.massKg}
                  <small>kg</small>
                </span>
              </div>
            </div>

            <div className="gr-chips">
              <span className="gr-chip">{derived.gears} marchas</span>
              <span className="gr-chip">{derived.profile}</span>
            </div>

            <div className="gr-stats" data-testid="garage-stats">
              {STAT_DEFS.map((stat) => {
                const score = ranking.scores[stat.scoreKey];
                const percent = Math.round(score * 100);
                return (
                  <StatBar
                    key={stat.key}
                    className="gr-stat"
                    label={stat.label}
                    value={percent}
                    percent={percent}
                    max={100}
                    size="sm"
                    tone={stat.key === 'grip' || stat.key === 'offroad' ? 'steel' : 'accent'}
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    aria-valuetext={`${percent} de 100`}
                    data-testid={`garage-stat-${stat.key}`}
                  />
                );
              })}
            </div>

            <section
              className="gr-paint"
              data-testid="garage-paint-section"
              aria-label="Cor da pintura"
            >
              <div className="gr-paint-head">
                <span className="gr-section-label">Cor da pintura</span>
                {paintSupported && (
                  <span
                    className={`gr-paint-current${paintHex ? '' : ' is-default'}`}
                    data-testid="garage-paint-current"
                  >
                    {(paintHex ?? spec.swatchHex).toUpperCase()}
                  </span>
                )}
              </div>

              {!paintSupported ? (
                <p className="gr-paint-notice" data-testid="garage-paint-notice">
                  Cor fixa neste modelo
                </p>
              ) : (
                <>
                  <div className="gr-paint-swatches" role="group" aria-label="Paleta de cores de pintura">
                    {PAINT_PALETTE.map((p) => {
                      const active = paintHex?.toLowerCase() === p.hex;
                      return (
                        <button
                          key={p.hex}
                          type="button"
                          className={`gr-paint-swatch${active ? ' is-active' : ''}`}
                          style={{ backgroundColor: p.hex }}
                          aria-label={`Pintar de ${p.name}`}
                          aria-pressed={active}
                          title={p.name}
                          data-paint-hex={p.hex}
                          onClick={() => onPickPaint?.(p.hex)}
                        />
                      );
                    })}
                  </div>

                  <div className="gr-paint-actions">
                    <label className="gr-paint-color">
                      <span>Cor livre</span>
                      <input
                        type="color"
                        value={paintValue}
                        onChange={(e) => onPickPaint?.(e.target.value)}
                        aria-label="Escolher cor livre da pintura"
                        data-testid="garage-paint-input"
                      />
                    </label>
                    <GameButton
                      variant="ghost"
                      size="sm"
                      className="gr-paint-reset"
                      icon={<RotateCcw size={14} />}
                      onClick={() => onResetPaint?.()}
                      disabled={!paintHex}
                      data-testid="garage-paint-reset"
                    >
                      {paintHex ? 'Restaurar' : 'Padrão'}
                    </GameButton>
                  </div>
                </>
              )}
            </section>
          </div>
        </GamePanel>
      </div>
    </div>
  );
}
