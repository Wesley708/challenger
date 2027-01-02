import { useEffect, useRef, type CSSProperties } from 'react';
import {
  ArrowRight,
  Car,
  ChevronRight,
  Flag,
  Maximize2,
  Minimize2,
  Settings,
} from 'lucide-react';
import { GameButton } from '../ui';
import { CAR_LIST, CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';
import {
  CAR_CLASSES,
  CAR_CLASS_ORDER,
  CARS_BY_CLASS,
  getCarClass,
  type CarClassId,
} from '../../engine/vehicles/carClasses';
import {
  getCurrentRound,
  sortStandings,
  type ChampionshipState,
} from '../../engine/race/championship';
import { MAPS, MAP_IDS, type MapId } from '../../engine/world/mapDefs';
import type { HelpTab } from './types';

const CLASS_SHORT_NAMES: Record<CarClassId, string> = {
  A: 'Supercarros',
  B: 'Esportivos',
  C: 'Populares',
};

// Classe A usa um amarelo mais claro para não se confundir com o laranja de ação (--ui-accent).
const CLASS_TONES: Record<CarClassId, { color: string; softColor: string }> = {
  A: { color: '#fde047', softColor: 'rgba(253, 224, 71, 0.15)' },
  B: { color: CAR_CLASSES.B.color, softColor: CAR_CLASSES.B.softColor },
  C: { color: CAR_CLASSES.C.color, softColor: CAR_CLASSES.C.softColor },
};

type CardStatus = 'idle' | 'active' | 'completed';

interface ClassCardModel {
  id: CarClassId;
  count: number;
  status: CardStatus;
  cta: 'INICIAR' | 'CONTINUAR' | 'VER RESULTADO';
  suffix: string;
  line1: string;
  line2: string;
  ariaLabel: string;
}

function buildCardModel(
  id: CarClassId,
  championship: ChampionshipState | null,
): ClassCardModel {
  const count = CARS_BY_CLASS[id]?.length ?? 0;
  const shortName = CLASS_SHORT_NAMES[id];
  if (championship && championship.classId === id) {
    const standings = sortStandings(championship.standings);
    const playerIndex = standings.findIndex((row) => row.isPlayer);
    const player = playerIndex >= 0 ? standings[playerIndex] : null;
    const position = playerIndex >= 0 ? playerIndex + 1 : 0;
    const points = player?.points ?? 0;

    if (championship.status === 'active') {
      const round = getCurrentRound(championship) ?? championship.rounds[championship.currentRound];
      const roundNumber = Math.min(
        championship.rounds.length || 3,
        Math.max(1, (round?.roundIndex ?? championship.currentRound) + 1),
      );
      const circuitName = round?.circuitName ?? '';
      const line1 = circuitName
        ? `RODADA ${roundNumber}/3 · ${circuitName}`
        : `RODADA ${roundNumber}/3`;
      const line2 = `Você: ${position}º · ${points} pts`;
      return {
        id,
        count,
        status: 'active',
        cta: 'CONTINUAR',
        suffix: 'EM ANDAMENTO',
        line1,
        line2,
        ariaLabel: `Classe ${id}, ${shortName}, ${count} carros. Campeonato em andamento, rodada ${roundNumber} de 3${circuitName ? `, ${circuitName}` : ''}. Você em ${position}º com ${points} pontos. Continuar campeonato`,
      };
    }

    const leader = standings[0] ?? null;
    const champion = leader ? (leader.isPlayer ? 'VOCÊ' : leader.driverName) : '—';
    const line1 = `CAMPEÃO: ${champion}`;
    const line2 = `Você: ${position}º · ${points} pts`;
    return {
      id,
      count,
      status: 'completed',
      cta: 'VER RESULTADO',
      suffix: 'CONCLUÍDO',
      line1,
      line2,
      ariaLabel: `Classe ${id}, ${shortName}, ${count} carros. Campeonato concluído, campeão ${champion}. Você em ${position}º com ${points} pontos. Ver resultado`,
    };
  }

  return {
    id,
    count,
    status: 'idle',
    cta: 'INICIAR',
    suffix: '',
    line1: `${count} carros`,
    line2: '',
    ariaLabel: `Classe ${id}, ${shortName}, ${count} carros, 3 rodadas. Iniciar campeonato`,
  };
}

export interface HomeScreenProps {
  selectedCarId: CarModelId;
  switchingCar: boolean;
  championship: ChampionshipState | null;
  quickMapId: MapId;
  onOpenChampionship: (classId: CarClassId) => void;
  onOpenQuick: () => void;
  onOpenGarage: () => void;
  onOpenSettings: () => void;
  onOpenHelp: (tab?: HelpTab) => void;
  onOpenDev: () => void;
  devMode: boolean;
  onGoHome?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  compactHud?: boolean;
}

export function HomeScreen({
  selectedCarId,
  switchingCar,
  championship,
  quickMapId,
  onOpenChampionship,
  onOpenQuick,
  onOpenGarage,
  onOpenSettings,
  onOpenHelp,
  onOpenDev,
  devMode,
  onGoHome,
  isFullscreen = false,
  onToggleFullscreen,
  compactHud = false,
}: HomeScreenProps) {
  const cardRefs = useRef<Partial<Record<CarClassId, HTMLButtonElement | null>>>({});
  const cards = CAR_CLASS_ORDER.map((id) => buildCardModel(id, championship));
  const carSpec = CAR_SPECS[selectedCarId];
  const carClass = getCarClass(selectedCarId);
  const quickMapName = MAPS[quickMapId]?.name ?? MAPS.coast.name;

  useEffect(() => {
    const preferred: CarClassId =
      championship && championship.status === 'active' ? championship.classId : 'A';
    cardRefs.current[preferred]?.focus({ preventScroll: true });
    // Somente na montagem da Home (o painel é remontado ao voltar para ela).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const note = championship
    ? championship.status === 'active'
      ? `Iniciar outra classe substitui o campeonato ativo da Classe ${championship.classId}.`
      : `Iniciar outra classe substitui o resultado da Classe ${championship.classId}.`
    : null;

  const footerSummary = compactHud
    ? `${CAR_LIST.length} carros · ${CAR_CLASS_ORDER.length} classes`
    : `${CAR_LIST.length} carros · ${CAR_CLASS_ORDER.length} classes · ${MAP_IDS.length} circuitos`;

  return (
    <div className="cr-home" data-testid="home-root">
      <header className="cr-home__topbar">
        <button
          type="button"
          className="cr-brand"
          onClick={onGoHome}
          aria-label="Classic Racing — início"
        >
          <span className="cr-brand__mark" aria-hidden="true">
            C
          </span>
          <span className="cr-brand__name">CLASSIC RACING</span>
        </button>

        <div className="cr-home__topbar-tools">
          {onToggleFullscreen ? (
            <button
              type="button"
              className="cr-icon-btn"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              data-testid="home-fullscreen-btn"
            >
              {isFullscreen ? (
                <Minimize2 size={18} aria-hidden="true" />
              ) : (
                <Maximize2 size={18} aria-hidden="true" />
              )}
            </button>
          ) : null}
        </div>
      </header>

      <main className="cr-home__rail">
        <div className="cr-home__headline">
          <span className="ui-kicker cr-home__kicker">CORRIDA POR CLASSES</span>
          <h1 className="cr-home__title">CLASSIC RACING</h1>
        </div>

        <section className="cr-home__champ" aria-labelledby="cr-home-champ-heading">
          <div className="cr-home__section-head">
            <h2 id="cr-home-champ-heading" className="cr-home__section-title">
              CAMPEONATO
            </h2>
            <span className="cr-home__section-sub">3 rodadas · 4 rivais · por classe</span>
          </div>

          <div className="cr-champ-grid" role="group" aria-label="Campeonato por classe">
            {cards.map((card) => {
              const tone = CLASS_TONES[card.id];
              const style = {
                '--cr-class': tone.color,
                '--cr-class-soft': tone.softColor,
              } as CSSProperties;
              return (
                <button
                  key={card.id}
                  ref={(el) => {
                    cardRefs.current[card.id] = el;
                  }}
                  type="button"
                  className={`cr-class-card cr-class-card--${card.status}`}
                  style={style}
                  data-testid={`home-champ-card-${card.id}`}
                  data-champ-class={card.id}
                  data-champ-status={card.status}
                  aria-label={card.ariaLabel}
                  onClick={() => onOpenChampionship(card.id)}
                >
                  <span className="cr-class-card__watermark" aria-hidden="true">
                    {card.id}
                  </span>
                  <span className="cr-class-card__top">
                    <span className="cr-class-card__kicker">
                      <span>CLASSE {card.id}</span>
                      {card.suffix ? (
                        <span className="cr-class-card__suffix">{card.suffix}</span>
                      ) : null}
                    </span>
                    <span className="cr-class-card__name">{CLASS_SHORT_NAMES[card.id]}</span>
                  </span>
                  <span className="cr-class-card__meta">
                    <span
                      className="cr-class-card__line cr-class-card__line--primary"
                      title={card.line1}
                    >
                      {card.line1}
                    </span>
                    {card.line2 ? (
                      <span className="cr-class-card__line">{card.line2}</span>
                    ) : null}
                  </span>
                  <span className="cr-class-card__cta">
                    <span className="cr-class-card__cta-label">{card.cta}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </span>
                </button>
              );
            })}
          </div>

          {note ? (
            <p className="cr-home__champ-note" data-testid="home-champ-note" aria-live="polite">
              {note}
            </p>
          ) : null}
        </section>

        <button
          type="button"
          className={`cr-quick-btn${switchingCar ? ' is-loading' : ''}`}
          data-testid="home-quick-btn"
          onClick={onOpenQuick}
          aria-label={`Corrida rápida. ${carSpec.name}, Classe ${carClass}, ${quickMapName}. Abrir opções`}
        >
          <span className="cr-quick-btn__icon" aria-hidden="true">
            <Flag size={20} />
          </span>
          <span className="cr-quick-btn__text">
            <span className="cr-quick-btn__label">CORRIDA RÁPIDA</span>
            <span className="cr-quick-btn__sub">
              {carSpec.name} · Classe {carClass} · {quickMapName}
            </span>
          </span>
          <ChevronRight size={20} className="cr-quick-btn__arrow" aria-hidden="true" />
        </button>

        <div className="cr-home__secondary-row">
          <GameButton
            variant="ghost"
            size="lg"
            block
            className="cr-home__secondary-btn"
            icon={<Car size={18} />}
            onClick={onOpenGarage}
            data-testid="home-garage-btn"
          >
            GARAGEM
          </GameButton>
          <GameButton
            variant="ghost"
            size="lg"
            block
            className="cr-home__secondary-btn"
            icon={<Settings size={18} />}
            onClick={onOpenSettings}
            data-testid="home-settings-btn"
          >
            AJUSTES
          </GameButton>
        </div>
      </main>

      <footer className="cr-home__footer">
        <div className="cr-home__foot-links">
          <button
            type="button"
            className="cr-foot-link"
            onClick={() => onOpenHelp('help')}
            data-testid="home-help-btn"
          >
            Ajuda (F1)
          </button>
          <span className="cr-foot-sep" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            className="cr-foot-link"
            onClick={() => onOpenHelp('credits')}
            data-testid="home-credits-btn"
          >
            Créditos
          </button>
          {devMode ? (
            <>
              <span className="cr-foot-sep" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                className="cr-foot-link cr-foot-link--dev"
                onClick={onOpenDev}
                data-testid="dev-entry"
                title="Abrir painel de desenvolvimento (Ctrl+Shift+D)"
              >
                DEV
              </button>
            </>
          ) : null}
        </div>
        <span className="cr-home__foot-summary">{footerSummary}</span>
      </footer>
    </div>
  );
}

export default HomeScreen;
