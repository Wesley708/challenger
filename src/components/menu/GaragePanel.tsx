import React from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { CAR_LIST, CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';

const PROFILE_LABELS: Record<string, string> = {
  v8_muscle: 'V8 Muscle',
  turbo_hatch: 'Turbo Hatch',
  baja_offroad: 'Off-road V8',
  flat6_sport: 'Esportivo',
  rally_turbo: 'Turbo Rally',
};

const DOT_LABELS: Record<CarModelId, string> = {
  challenger: 'Challenger',
  i30: 'i30 N',
  baja_buggy: 'Baja',
  porsche_911: 'Porsche',
  urus: 'Urus',
  carro_rally: 'Rally',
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
}

export function GaragePanel({
  selectedCarId,
  switchingCar,
  onCycleCar,
  onSelectCar,
  onPlay,
}: GaragePanelProps) {
  const spec = CAR_SPECS[selectedCarId];
  const derived = getCarDerivedSpecs(selectedCarId);
  const index = CAR_LIST.findIndex((c) => c.id === selectedCarId);
  const prevSpec = CAR_LIST[(index - 1 + CAR_LIST.length) % CAR_LIST.length];
  const nextSpec = CAR_LIST[(index + 1) % CAR_LIST.length];

  return (
    <div className="ch-stack">
      <div className="ch-panel-head">
        <div>
          <h2 className="ch-panel-title">
            Garagem <em>· {CAR_LIST.length} carros</em>
          </h2>
          <p className="ch-panel-desc">
            Escolha seu carro. O modelo selecionado aparece na cena ao lado em tempo real.
          </p>
        </div>
        <span className="ch-chip is-gold">
          {index + 1}/{CAR_LIST.length}
        </span>
      </div>

      {/* Seleção direta + setas */}
      <div className="ch-garage-selector">
        <button
          type="button"
          className="ch-icon-btn"
          onClick={() => onSelectCar(prevSpec.id)}
          disabled={switchingCar}
          aria-label={`Carro anterior: ${prevSpec.name}`}
          title={`Anterior: ${prevSpec.shortName}`}
        >
          <ChevronLeft />
        </button>
        <div className="ch-garage-dots" role="group" aria-label="Selecionar carro">
          {CAR_LIST.map((car) => {
            const active = car.id === selectedCarId;
            return (
              <button
                key={car.id}
                type="button"
                className="ch-car-dot"
                aria-pressed={active}
                aria-label={`Selecionar ${car.name}`}
                title={`${car.name} — ${car.subtitle}`}
                onClick={() => onSelectCar(car.id)}
                disabled={switchingCar}
              >
                <span
                  className="ch-car-dot-swatch"
                  style={{ backgroundColor: car.swatchHex }}
                  aria-hidden="true"
                />
                <span className="ch-car-dot-name">{DOT_LABELS[car.id] ?? car.shortName}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="ch-icon-btn"
          onClick={onCycleCar}
          disabled={switchingCar}
          aria-label={`Próximo carro: ${nextSpec.name}`}
          title={`Próximo: ${nextSpec.shortName} (ciclo)`}
        >
          <ChevronRight />
        </button>
      </div>

      {/* Cartão do carro selecionado */}
      <div
        className="ch-garage-hero"
        style={{ '--ch-car-color': spec.standingsColor } as React.CSSProperties}
      >
        <div className="ch-row" style={{ alignItems: 'flex-start', gap: 12 }}>
          <span
            className="ch-swatch"
            style={{ backgroundColor: spec.swatchHex, width: 44, height: 44, borderRadius: 12 }}
            aria-hidden="true"
          />
          <div className="ch-grow">
            <div className="ch-kicker" style={{ marginBottom: 4 }}>
              {switchingCar ? 'Trocando modelo…' : `Selecionado · ${index + 1} de ${CAR_LIST.length}`}
            </div>
            <h3 className="ch-garage-name">{spec.name}</h3>
            <p className="ch-garage-sub">{spec.subtitle}</p>
          </div>
        </div>

        <div className="ch-spec-grid">
          <div className="ch-spec">
            <span className="ch-spec-label">Peso</span>
            <span className="ch-spec-value">
              {derived.massKg} <small>kg</small>
            </span>
          </div>
          <div className="ch-spec">
            <span className="ch-spec-label">Vel. máx. teórica</span>
            <span className="ch-spec-value">
              {derived.topSpeedKmh} <small>km/h</small>
            </span>
          </div>
          <div className="ch-spec">
            <span className="ch-spec-label">Marchas</span>
            <span className="ch-spec-value">{derived.gears}</span>
          </div>
          <div className="ch-spec">
            <span className="ch-spec-label">Aderência máx.</span>
            <span className="ch-spec-value">
              {derived.latG} <small>g</small>
            </span>
          </div>
          <div className="ch-spec">
            <span className="ch-spec-label">Entre-eixos</span>
            <span className="ch-spec-value">
              {derived.wheelbaseM} <small>m</small>
            </span>
          </div>
          <div className="ch-spec">
            <span className="ch-spec-label">Perfil</span>
            <span className="ch-spec-value" style={{ fontSize: 12 }}>
              {derived.profile}
            </span>
          </div>
        </div>
      </div>

      <div className="ch-row" style={{ gap: 8 }}>
        <button
          type="button"
          className="ch-btn is-gold ch-grow"
          onClick={onPlay}
          aria-label={`Jogar com ${spec.name}`}
        >
          <Play /> Jogar com este carro
        </button>
        <span className="ch-card-hint" style={{ maxWidth: 190 }}>
          Velocidade e aderência derivadas dos dados físicos do modelo.
        </span>
      </div>
    </div>
  );
}
