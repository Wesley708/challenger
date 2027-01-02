import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  Check,
  Flag,
  Info,
  ListOrdered,
  LoaderCircle,
  Play,
  RotateCcw,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { CAR_SPECS, type CarModelId } from '../../engine/vehicles/carMechanics';
import {
  CAR_CLASSES,
  CAR_CLASS_ORDER,
  CARS_BY_CLASS,
  getCarClass,
  getCarRankingEntry,
  type CarClassId,
} from '../../engine/vehicles/carClasses';
import {
  CHAMPIONSHIP_NPC_COUNT,
  CHAMPIONSHIP_POINTS,
  CHAMPIONSHIP_ROUND_COUNT,
  CHAMPIONSHIP_ROUND_MAPS,
  FASTEST_LAP_BONUS,
  createChampionship,
  getCurrentRound,
  sortStandings,
  type ChampionshipState,
} from '../../engine/race/championship';
import { MAPS } from '../../engine/world/mapDefs';
import { GameButton, GameModal, GamePanel, GameTabs, type GameTab } from '../ui';
import './championship.css';

const CLASS_SHORT_NAMES: Record<CarClassId, string> = {
  A: 'Supercarros',
  B: 'Esportivos',
  C: 'Populares',
};

// Complemento do nome completo que não repete o nome curto exibido no título.
const CLASS_DESCRIPTORS: Record<CarClassId, string> = {
  A: 'Esportivos',
  B: 'Médios & Clássicos',
  C: 'Clássicos de entrada',
};

// Classe A usa amarelo mais claro para separar do laranja de ação (--ui-accent).
const CLASS_TONES: Record<CarClassId, { color: string; softColor: string }> = {
  A: { color: '#fde047', softColor: 'rgba(253, 224, 71, 0.15)' },
  B: { color: CAR_CLASSES.B.color, softColor: CAR_CLASSES.B.softColor },
  C: { color: CAR_CLASSES.C.color, softColor: CAR_CLASSES.C.softColor },
};

export interface ClassesPanelProps {
  selectedCarId: CarModelId;
  switchingCar: boolean;
  onSelectCar: (id: CarModelId) => void;
  championship: ChampionshipState | null;
  applyingChampionship: boolean;
  onStartChampionship: (
    classId: CarClassId,
    carId: CarModelId,
    preview?: ChampionshipState,
  ) => void;
  onContinueChampionship: () => void;
  onAbandonChampionship: () => void;
  /** Classe escolhida na Home (opcional; sem ela usa o campeonato ou o carro atual). */
  initialClassId?: CarClassId | null;
  /** Volta para a Home (opcional; o shell integrador pode passar onPanelChange). */
  onBack?: () => void;
}

type ConfirmState =
  | { kind: 'replace'; targetClass: CarClassId }
  | { kind: 'abandon' }
  | { kind: 'clear-result' };

interface LaunchInfo {
  classId: CarClassId;
  roundNumber: number;
  circuitName: string;
}

function classInitialCar(classId: CarClassId, selectedCarId: CarModelId): CarModelId {
  const cars = CARS_BY_CLASS[classId];
  return cars.includes(selectedCarId) ? selectedCarId : (cars[0] ?? selectedCarId);
}

export function ClassesPanel({
  selectedCarId,
  switchingCar,
  onSelectCar,
  championship,
  applyingChampionship,
  initialClassId,
  onStartChampionship,
  onContinueChampionship,
  onAbandonChampionship,
  onBack,
}: ClassesPanelProps) {
  const selectedClass = getCarClass(selectedCarId);

  const initialClass: CarClassId =
    initialClassId ?? championship?.classId ?? getCarClass(selectedCarId);

  const [activeClassId, setActiveClassId] = useState<CarClassId>(initialClass);
  const [pendingCarId, setPendingCarId] = useState<CarModelId>(() =>
    classInitialCar(initialClass, selectedCarId),
  );
  const [setupMode, setSetupMode] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [launchInfo, setLaunchInfo] = useState<LaunchInfo | null>(null);

  const cancelRef = useRef<HTMLButtonElement>(null);
  const initialFocusClassRef = useRef<CarClassId>(initialClass);
  const prevInitialClassRef = useRef<CarClassId | null>(initialClassId ?? null);
  const carGridRef = useRef<HTMLDivElement>(null);
  const [carListState, setCarListState] = useState({ visible: 0, total: 0, scrollable: false });

  const activeCars = CARS_BY_CLASS[activeClassId];
  const activeMeta = CAR_CLASSES[activeClassId];
  const activeTone = CLASS_TONES[activeClassId];
  const pendingCar: CarModelId = activeCars.includes(pendingCarId)
    ? pendingCarId
    : (activeCars[0] ?? selectedCarId);

  const championshipHere =
    championship && championship.classId === activeClassId ? championship : null;
  const viewKind: 'setup' | 'active' | 'completed' = championshipHere
    ? championshipHere.status === 'completed' && setupMode
      ? 'setup'
      : championshipHere.status
    : 'setup';
  const showSetup = viewKind === 'setup';

  const preview = useMemo(() => {
    if (viewKind !== 'setup') return null;
    return createChampionship(activeClassId, pendingCar);
  }, [viewKind, activeClassId, pendingCar]);

  const previewLineup = preview?.rounds[0]?.npcLineup ?? [];

  const sortedStandings = useMemo(
    () => (championship ? sortStandings(championship.standings) : []),
    [championship],
  );
  const playerRow = sortedStandings.find((row) => row.isPlayer) ?? null;
  const playerPosition = playerRow ? sortedStandings.indexOf(playerRow) + 1 : null;
  const champion = sortedStandings[0] ?? null;
  const currentRound = championship ? getCurrentRound(championship) : null;

  const ribbonChampionship =
    showSetup && championship && championship.classId !== activeClassId ? championship : null;

  /* ----------------------------- efeitos ----------------------------- */

  // Expõe os testids das abas do GameTabs (a API do componente não aceita data-* por aba).
  useEffect(() => {
    const list = document.getElementById('classes-tabs');
    if (!list) return;
    for (const id of CAR_CLASS_ORDER) {
      const tab = list.querySelector<HTMLButtonElement>(`#classes-tabs-tab-${id}`);
      if (!tab) continue;
      tab.setAttribute('data-testid', `champ-class-tab-${id}`);
      tab.setAttribute('data-champ-class', id);
    }
  });

  // Foco inicial na aba da classe selecionada.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(`classes-tabs-tab-${initialFocusClassRef.current}`)
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Sincroniza a classe quando a Home abre o painel com outra classe.
  useEffect(() => {
    if (!initialClassId) return;
    if (initialClassId === prevInitialClassRef.current) return;
    prevInitialClassRef.current = initialClassId;
    if (initialClassId === activeClassId) return;
    setActiveClassId(initialClassId);
    setSetupMode(false);
    const nextCar = classInitialCar(initialClassId, selectedCarId);
    setPendingCarId(nextCar);
    if (nextCar !== selectedCarId) onSelectCar(nextCar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialClassId]);

  // Carro selecionado externamente (ex.: troca terminou) reflete no setup da classe.
  useEffect(() => {
    if (switchingCar || applyingChampionship) return;
    if (!CARS_BY_CLASS[activeClassId].includes(selectedCarId)) return;
    setPendingCarId((prev) => (prev === selectedCarId ? prev : selectedCarId));
  }, [selectedCarId, activeClassId, switchingCar, applyingChampionship]);

  useEffect(() => {
    if (!championship || championship.status === 'active') setSetupMode(false);
  }, [championship]);

  useEffect(() => {
    if (!applyingChampionship) setLaunchInfo(null);
  }, [applyingChampionship]);

  // Contador "X de Y" e fade inferior da lista de carros conforme o scroll.
  useEffect(() => {
    if (viewKind !== 'setup') return;
    const el = carGridRef.current;
    if (!el) return;
    const measure = () => {
      const listRect = el.getBoundingClientRect();
      const options = Array.from(
        el.querySelectorAll<HTMLElement>('[data-champ-car-option]'),
      );
      let visible = 0;
      for (const option of options) {
        const rect = option.getBoundingClientRect();
        const overlap = Math.min(rect.bottom, listRect.bottom) - Math.max(rect.top, listRect.top);
        if (overlap >= Math.min(rect.height * 0.6, 24)) visible += 1;
      }
      const next = {
        visible: visible || options.length,
        total: options.length,
        scrollable: el.scrollHeight > el.clientHeight + 2,
      };
      setCarListState((prev) =>
        prev.visible === next.visible &&
        prev.total === next.total &&
        prev.scrollable === next.scrollable
          ? prev
          : next,
      );
    };
    const raf = window.requestAnimationFrame(measure);
    el.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(raf);
      el.removeEventListener('scroll', measure);
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [viewKind, activeClassId, activeCars.length]);

  useEffect(() => {
    if (viewKind !== 'setup') return;
    const el = carGridRef.current;
    if (el) el.scrollTop = 0;
  }, [viewKind, activeClassId]);

  useEffect(() => {
    if (!championship && confirm) setConfirm(null);
  }, [championship, confirm]);

  /* ----------------------------- ações ----------------------------- */

  const handleBack = () => {
    if (applyingChampionship) return;
    if (onBack) {
      onBack();
      return;
    }
    window.dispatchEvent(new CustomEvent('classic-racing:panel-back'));
  };

  // Esc sem modal volta para a Home (o GameModal já trata o Esc dos modais).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (confirm || applyingChampionship) return;
      handleBack();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirm, applyingChampionship, onBack]);

  const selectClass = (classId: CarClassId) => {
    if (applyingChampionship) return;
    setActiveClassId(classId);
    setSetupMode(false);
    const nextCar = classInitialCar(classId, selectedCarId);
    setPendingCarId(nextCar);
    if (nextCar !== selectedCarId) onSelectCar(nextCar);
  };

  const pickCar = (carId: CarModelId) => {
    if (applyingChampionship) return;
    setPendingCarId(carId);
    if (carId !== selectedCarId) onSelectCar(carId);
  };

  const performStart = () => {
    if (applyingChampionship || switchingCar) return;
    const carId = pendingCar;
    if (!carId) return;
    const previewState = preview ?? createChampionship(activeClassId, carId);
    const roundOne = previewState.rounds[0];
    setLaunchInfo({
      classId: activeClassId,
      roundNumber: 1,
      circuitName:
        roundOne?.circuitName ?? MAPS[CHAMPIONSHIP_ROUND_MAPS[0]]?.name ?? '',
    });
    setConfirm(null);
    onStartChampionship(activeClassId, carId, previewState);
  };

  const handleStart = () => {
    if (applyingChampionship || switchingCar || !pendingCar) return;
    if (championship) {
      setConfirm({ kind: 'replace', targetClass: activeClassId });
      return;
    }
    performStart();
  };

  const handleContinue = () => {
    if (applyingChampionship || !championship || championship.status !== 'active') return;
    const round = getCurrentRound(championship);
    if (!round) return;
    setLaunchInfo({
      classId: championship.classId,
      roundNumber: round.roundIndex + 1,
      circuitName: round.circuitName,
    });
    onContinueChampionship();
  };

  const handleNewChampionship = () => {
    if (applyingChampionship) return;
    setSetupMode(true);
    const nextCar = classInitialCar(activeClassId, selectedCarId);
    setPendingCarId(nextCar);
    if (nextCar !== selectedCarId) onSelectCar(nextCar);
  };

  const confirmAbandon = () => {
    if (applyingChampionship) return;
    setConfirm(null);
    onAbandonChampionship();
  };

  const confirmClearResult = () => {
    if (applyingChampionship) return;
    setConfirm(null);
    onAbandonChampionship();
  };

  /* ----------------------------- derivados de UI ----------------------------- */

  const tabs: GameTab<CarClassId>[] = CAR_CLASS_ORDER.map((classId) => {
    const meta = CAR_CLASSES[classId];
    const count = CARS_BY_CLASS[classId].length;
    const hasChamp = Boolean(championship && championship.classId === classId);
    const badge = hasChamp && championship
      ? championship.status === 'active'
        ? 'Ativo'
        : 'Concluído'
      : undefined;
    return {
      id: classId,
      ariaLabel: `${meta.label}, ${meta.name}, ${count} carros, ${CHAMPIONSHIP_ROUND_COUNT} rodadas${badge ? `, ${badge}` : ''}`,
      controls: `champ-panel-${classId}`,
      disabled: applyingChampionship,
      badge,
      label: (
        <span className="champ-tab">
          <span className="champ-tab-letter" aria-hidden="true">
            {classId}
          </span>
          <span className="champ-tab-copy">
            <span className="champ-tab-name">Classe {classId}</span>
            <span className="champ-tab-meta">
              {CLASS_SHORT_NAMES[classId]} · {count} carros
            </span>
          </span>
        </span>
      ),
    };
  });

  const replaceNote = showSetup && championship
    ? championship.classId === activeClassId
      ? `O resultado da Classe ${activeClassId} será substituído.`
      : championship.status === 'active'
        ? `Iniciar a Classe ${activeClassId} substitui o campeonato ativo da Classe ${championship.classId}.`
        : `Iniciar a Classe ${activeClassId} substitui o resultado da Classe ${championship.classId}.`
    : null;

  const modalConfig = (() => {
    if (!confirm || !championship) return null;
    if (confirm.kind === 'replace') {
      const existingActive = championship.status === 'active';
      return {
        title: existingActive ? 'Substituir campeonato?' : 'Substituir resultado?',
        eyebrow: `Classe ${confirm.targetClass} · ${CAR_CLASSES[confirm.targetClass].name}`,
        description: existingActive
          ? `Classe ${championship.classId} · Rodada ${championship.currentRound + 1}/${CHAMPIONSHIP_ROUND_COUNT} será perdido.`
          : `O resultado da Classe ${championship.classId} será substituído.`,
        icon: <Trophy size={19} />,
        cancelTestId: 'champ-replace-cancel',
        confirmTestId: 'champ-replace-confirm',
        confirmLabel: 'SUBSTITUIR E INICIAR',
        confirmVariant: 'primary' as const,
        onConfirm: performStart,
      };
    }
    if (confirm.kind === 'abandon') {
      return {
        title: 'Abandonar campeonato?',
        eyebrow: `Classe ${championship.classId} · ${CAR_CLASSES[championship.classId].name}`,
        description: `Classe ${championship.classId} · Rodada ${championship.currentRound + 1}/${CHAMPIONSHIP_ROUND_COUNT} será perdido.`,
        icon: <AlertTriangle size={19} />,
        cancelTestId: 'champ-abandon-cancel',
        confirmTestId: 'champ-abandon-confirm',
        confirmLabel: 'ABANDONAR',
        confirmVariant: 'danger' as const,
        onConfirm: confirmAbandon,
      };
    }
    return {
      title: 'Apagar resultado?',
      eyebrow: `Classe ${championship.classId} · Concluído`,
      description: `O resultado da Classe ${championship.classId} será removido.`,
      icon: <AlertTriangle size={19} />,
      cancelTestId: 'champ-clear-result-cancel',
      confirmTestId: 'champ-clear-result-confirm',
      confirmLabel: 'APAGAR RESULTADO',
      confirmVariant: 'danger' as const,
      onConfirm: confirmClearResult,
    };
  })();

  const applyingContext: LaunchInfo | null = (() => {
    if (launchInfo) return launchInfo;
    if (championship?.status === 'active') {
      const round = getCurrentRound(championship);
      return {
        classId: championship.classId,
        roundNumber: (round?.roundIndex ?? championship.currentRound) + 1,
        circuitName: round?.circuitName ?? MAPS[CHAMPIONSHIP_ROUND_MAPS[0]]?.name ?? '',
      };
    }
    if (preview) {
      return {
        classId: activeClassId,
        roundNumber: 1,
        circuitName: preview.rounds[0]?.circuitName ?? MAPS[CHAMPIONSHIP_ROUND_MAPS[0]]?.name ?? '',
      };
    }
    return null;
  })();

  const renderGridRows = (
    npcs: readonly {
      npcId: number;
      driverName: string;
      colorHex: string;
      carId: CarModelId;
    }[],
    playerCar: CarModelId,
  ) => (
    <>
      <li className="champ-grid-row is-player" data-grid-row="player" key="player">
        <span className="champ-grid-pos">1</span>
        <span
          className="champ-swatch"
          style={{ backgroundColor: CAR_SPECS[playerCar]?.swatchHex ?? activeMeta.color }}
          aria-hidden="true"
        />
        <span className="champ-grid-driver">Você</span>
        <span className="champ-grid-car">{CAR_SPECS[playerCar]?.shortName ?? playerCar}</span>
      </li>
      {npcs.map((npc, idx) => (
        <li
          key={npc.npcId}
          className="champ-grid-row"
          data-grid-row="npc"
          data-grid-npc-id={npc.npcId}
          data-grid-car={npc.carId}
        >
          <span className="champ-grid-pos">{idx + 2}</span>
          <span
            className="champ-swatch"
            style={{
              backgroundColor: CAR_SPECS[npc.carId]?.swatchHex ?? npc.colorHex,
            }}
            aria-hidden="true"
          />
          <span className="champ-grid-driver">{npc.driverName}</span>
          <span className="champ-grid-car">{CAR_SPECS[npc.carId]?.shortName ?? npc.carId}</span>
        </li>
      ))}
    </>
  );

  const renderStandings = () => (
    <table className="champ-table" data-testid="champ-standings">
      <colgroup>
        <col style={{ width: '34px' }} />
        <col style={{ width: '38%' }} />
        <col style={{ width: '27%' }} />
        <col style={{ width: '52px' }} />
        <col style={{ width: '30px' }} />
        <col style={{ width: '30px' }} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col">Piloto</th>
          <th scope="col">Carro</th>
          <th scope="col" className="num">
            Pts
          </th>
          <th scope="col" className="num" title="Vitórias">
            V
          </th>
          <th scope="col" className="num" title="Voltas rápidas">
            VR
          </th>
        </tr>
      </thead>
      <tbody>
        {sortedStandings.map((row, idx) => (
          <tr
            key={row.driverId}
            className={row.isPlayer ? 'is-player' : undefined}
            data-testid="champ-standing-row"
            data-driver-id={row.driverId}
            data-points={row.points}
          >
            <td className="champ-pos">{idx + 1}º</td>
            <td>
              <span className="champ-driver">
                <span
                  className="champ-swatch"
                  style={{
                    backgroundColor: CAR_SPECS[row.carId]?.standingsColor ?? '#94a3b8',
                  }}
                  aria-hidden="true"
                />
                <span className="champ-driver-name">{row.driverName}</span>
                {row.isPlayer ? <span className="champ-you">Você</span> : null}
              </span>
            </td>
            <td className="champ-car">{CAR_SPECS[row.carId]?.shortName ?? row.carId}</td>
            <td className="num champ-pts">{row.points}</td>
            <td className="num">{row.wins}</td>
            <td className="num">{row.fastestLaps}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  const renderChampionshipCalendar = (state: ChampionshipState) => (
    <ol
      className="champ-cal-cards"
      data-testid="champ-calendar"
      aria-label="Calendário do campeonato"
    >
      {state.rounds.map((round) => {
        const isCurrent = state.status === 'active' && round.roundIndex === state.currentRound;
        const res = round.results.find((r) => r.driverId === 'player');
        const badge = round.completed ? 'Concluída' : isCurrent ? 'Rodada atual' : 'Agendada';
        const result = round.completed
          ? res
            ? `${res.position}º · +${res.totalPoints} pts`
            : 'Concluída'
          : isCurrent
            ? 'Em andamento'
            : 'A disputar';
        return (
          <li
            key={round.roundIndex}
            className={`champ-cal-card${round.completed ? ' is-done' : ''}${isCurrent ? ' is-current' : ''}`}
            data-testid={`champ-round-${round.roundIndex}`}
            data-round-index={round.roundIndex}
            data-round-map={round.mapId}
          >
            <div className="champ-cal-card-top">
              <span className="champ-cal-card-r">R{round.roundIndex + 1}</span>
              <span className="champ-cal-card-badge">{badge}</span>
            </div>
            <div className="champ-cal-card-name">{round.circuitName}</div>
            <div className="champ-cal-card-result">{result}</div>
          </li>
        );
      })}
    </ol>
  );

  const renderRules = () => (
    <div
      className="champ-rules"
      title={`4 rivais sorteados da mesma classe · Pontuação ${CHAMPIONSHIP_POINTS.slice(0, 6).join(' · ')} + ${FASTEST_LAP_BONUS} pela volta mais rápida`}
    >
      <span className="ui-label">REGRAS</span>
      <span className="champ-rules-text">
        Pontos {CHAMPIONSHIP_POINTS.slice(0, 6).join('·')} · +{FASTEST_LAP_BONUS} volta rápida · 4
        rivais sorteados da mesma classe
      </span>
    </div>
  );

  /* ----------------------------- render ----------------------------- */

  return (
    <div
      className="ui-shell ui-shell--overlay champ-screen"
      data-testid="champ-screen"
      data-champ-class={activeClassId}
      data-champ-view={viewKind}
      data-champ-status={championshipHere ? championshipHere.status : 'none'}
      style={
        {
          '--champ-class-color': activeTone.color,
          '--champ-class-soft': activeTone.softColor,
        } as CSSProperties
      }
      aria-busy={applyingChampionship || undefined}
    >
      <div className="ui-shell__scrim champ-scrim" aria-hidden="true" />

      <div className="ui-safe champ-safe">
        <div className="champ-frame">
          <header className="ui-topbar champ-topbar">
            <div className="champ-topbar-left">
              <button
                type="button"
                className="ui-back"
                data-testid="back-btn"
                onClick={handleBack}
                disabled={applyingChampionship}
              >
                VOLTAR
              </button>
              <div className="champ-heading">
                <h1 className="ui-title champ-title">CAMPEONATO</h1>
              </div>
            </div>
            <div className="champ-topbar-right">
              <span
                className="champ-meta-chip champ-meta-chip--car"
                title={`Seu carro atual: ${CAR_SPECS[selectedCarId].name} · Classe ${selectedClass}`}
              >
                <span className="champ-chip-dot" aria-hidden="true" />
                {CAR_SPECS[selectedCarId].shortName}
                <span className="champ-meta-sep" aria-hidden="true">
                  ·
                </span>
                Classe {selectedClass}
              </span>
            </div>
          </header>

          <GameTabs
            id="classes-tabs"
            className="champ-tabs"
            ariaLabel="Classes de corrida"
            value={activeClassId}
            onChange={selectClass}
            size="lg"
            block
            tabs={tabs}
          />

          {ribbonChampionship && (
            <div
              className={`champ-ribbon is-${ribbonChampionship.status}`}
              data-testid="champ-active-ribbon"
              data-champ-class={ribbonChampionship.classId}
              data-champ-status={ribbonChampionship.status}
              style={
                {
                  '--ribbon-color': CLASS_TONES[ribbonChampionship.classId].color,
                } as CSSProperties
              }
            >
              <span className="champ-ribbon-dot" aria-hidden="true" />
              <span className="champ-ribbon-text">
                {ribbonChampionship.status === 'active' ? (
                  <>
                    Ativo: <strong>Classe {ribbonChampionship.classId}</strong> · Rodada{' '}
                    {ribbonChampionship.currentRound + 1}/{CHAMPIONSHIP_ROUND_COUNT}
                  </>
                ) : (
                  <>
                    Concluído: <strong>Classe {ribbonChampionship.classId}</strong> · Campeão:{' '}
                    {champion?.driverName ?? '—'}
                  </>
                )}
              </span>
              {ribbonChampionship.status === 'active' ? (
                <GameButton
                  variant="steel"
                  size="sm"
                  onClick={handleContinue}
                  disabled={applyingChampionship}
                  data-testid="champ-ribbon-continue"
                >
                  CONTINUAR
                </GameButton>
              ) : (
                <GameButton
                  variant="steel"
                  size="sm"
                  onClick={() => selectClass(ribbonChampionship.classId)}
                  disabled={applyingChampionship}
                  data-testid="champ-ribbon-view"
                >
                  VER RESULTADO
                </GameButton>
              )}
            </div>
          )}

          <p className="ui-sr-only" aria-live="polite">
            {`Classe ${activeClassId}, ${activeMeta.name}, ${activeCars.length} carros`}
          </p>

          <main
            id={`champ-panel-${activeClassId}`}
            role="tabpanel"
            aria-labelledby={`classes-tabs-tab-${activeClassId}`}
            className="champ-body"
            data-testid="classes-panel"
          >
            {viewKind === 'setup' && preview && (
              <div className="champ-setup">
                <div className="champ-setup-cols">
                  <GamePanel
                    padding="sm"
                    className="champ-panel champ-setup-left"
                    variant="glass"
                    rail
                  >
                    <div className="champ-class-head">
                      <span className="champ-class-letter" aria-hidden="true">
                        {activeClassId}
                      </span>
                      <div className="champ-class-copy">
                        <h2
                          className="champ-class-name"
                          title={`Classe ${activeClassId} · ${activeMeta.name}`}
                        >
                          Classe {activeClassId} · {CLASS_SHORT_NAMES[activeClassId]}
                        </h2>
                        <p className="champ-class-meta">
                          {activeCars.length} carros · {CLASS_DESCRIPTORS[activeClassId]} ·{' '}
                          {CHAMPIONSHIP_ROUND_COUNT} rodadas · {CHAMPIONSHIP_NPC_COUNT} rivais · 3
                          voltas
                        </p>
                      </div>
                    </div>

                    <div className="champ-section-head">
                      <span className="ui-label">CARRO DA CLASSE</span>
                      <span className="champ-section-head-right">
                        <span className="champ-section-note" title={CAR_SPECS[pendingCar].name}>
                          {switchingCar ? 'Carregando…' : CAR_SPECS[pendingCar].name}
                        </span>
                        <span
                          className="champ-car-count"
                          data-testid="champ-car-count"
                          title="Carros visíveis na lista"
                        >
                          {Math.min(carListState.visible || activeCars.length, activeCars.length)}{' '}
                          de {activeCars.length}
                        </span>
                      </span>
                    </div>

                    <div
                      className={`champ-car-grid-wrap${
                        carListState.total === activeCars.length && carListState.scrollable
                          ? ' is-scrollable'
                          : ''
                      }`}
                    >
                      <div
                        ref={carGridRef}
                        className="champ-car-grid"
                        role="group"
                        aria-label={`Escolher carro da Classe ${activeClassId}`}
                      >
                        {activeCars.map((carId) => {
                          const spec = CAR_SPECS[carId];
                          const entry = getCarRankingEntry(carId);
                          const selected = pendingCar === carId;
                          return (
                            <button
                              key={carId}
                              type="button"
                              className={`champ-car-option${selected ? ' is-selected' : ''}`}
                              aria-pressed={selected}
                              aria-label={`${spec.name}, Classe ${activeClassId}`}
                              onClick={() => pickCar(carId)}
                              disabled={applyingChampionship || (switchingCar && !selected)}
                              data-champ-car-option={carId}
                              data-car-id={carId}
                              data-class={activeClassId}
                              data-rank-position={entry.position}
                              data-rank-index={entry.index}
                              title={`${spec.name} — ${spec.subtitle}`}
                            >
                              <span
                                className="champ-swatch"
                                style={{ backgroundColor: spec.swatchHex }}
                                aria-hidden="true"
                              />
                              <span className="champ-car-copy">
                                <span className="champ-car-name">{spec.shortName}</span>
                                <span className="champ-car-sub">{spec.subtitle}</span>
                              </span>
                              {selected && (
                                <span className="champ-car-check" aria-hidden="true">
                                  <Check size={12} strokeWidth={3} />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                      <span className="champ-car-grid-fade" aria-hidden="true" />
                    </div>
                  </GamePanel>

                  <div className="champ-setup-side">
                    <GamePanel
                      padding="sm"
                      className="champ-panel champ-cal-panel"
                      icon={<Flag size={15} />}
                      title="CALENDÁRIO"
                      actions={
                        <span className="champ-mini-count">
                          {CHAMPIONSHIP_ROUND_COUNT} RODADAS
                        </span>
                      }
                    >
                      <ol
                        className="champ-cal-list"
                        data-testid="champ-calendar"
                        aria-label="Calendário do campeonato"
                      >
                        {CHAMPIONSHIP_ROUND_MAPS.map((mapId, idx) => (
                          <li
                            key={mapId}
                            className="champ-cal-row"
                            data-testid={`champ-round-${idx}`}
                            data-round-index={idx}
                            data-round-map={mapId}
                          >
                            <span className="champ-cal-round">R{idx + 1}</span>
                            <span className="champ-cal-name">{MAPS[mapId].name}</span>
                            <span className="champ-cal-status">A disputar</span>
                          </li>
                        ))}
                      </ol>
                    </GamePanel>

                    <GamePanel
                      padding="sm"
                      className="champ-panel champ-grid-panel"
                      icon={<Users size={15} />}
                      title="GRID · RODADA 1"
                      actions={<span className="champ-mini-count">5 CARROS</span>}
                    >
                      <ol
                        className="champ-grid-list"
                        data-testid="champ-grid-preview"
                        data-preview-cars={previewLineup.map((n) => n.carId).join(',')}
                      >
                        {renderGridRows(previewLineup, pendingCar)}
                      </ol>
                    </GamePanel>

                  </div>
                </div>

                {renderRules()}

                <div className="champ-action-bar">
                  <div className="champ-action-note">
                    {replaceNote && (
                      <span className="champ-warn" data-testid="champ-replace-note">
                        <Info size={14} aria-hidden="true" /> {replaceNote}
                      </span>
                    )}
                  </div>
                  <div className="champ-action-buttons">
                    <GameButton
                      variant="primary"
                      size="lg"
                      icon={<Play size={18} />}
                      onClick={handleStart}
                      disabled={applyingChampionship || switchingCar || !pendingCar}
                      data-testid="champ-confirm-start"
                      data-champ-confirm-class={activeClassId}
                      data-champ-confirm-car={pendingCar}
                    >
                      {applyingChampionship
                        ? 'PREPARANDO…'
                        : `INICIAR CLASSE ${activeClassId}`}
                    </GameButton>
                  </div>
                </div>
              </div>
            )}

            {viewKind === 'active' && championshipHere && currentRound && (
              <div className="champ-overview">
                <section
                  className="champ-banner"
                  data-testid="champ-banner"
                  data-champ-class={championshipHere.classId}
                  data-champ-status={championshipHere.status}
                >
                  <div className="champ-banner-copy">
                    <span className="ui-kicker champ-banner-kicker">
                      CLASSE {championshipHere.classId} · EM ANDAMENTO
                    </span>
                    <h2 className="champ-banner-round">
                      Rodada {currentRound.roundIndex + 1}/{CHAMPIONSHIP_ROUND_COUNT}
                      <span className="champ-banner-circuit"> · {currentRound.circuitName}</span>
                    </h2>
                    <div className="champ-banner-meta">
                      <span>
                        {CAR_SPECS[championshipHere.playerCarId]?.name ??
                          championshipHere.playerCarId}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>3 voltas</span>
                      {playerRow && playerPosition !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="champ-banner-you">
                            Você: {playerPosition}º · {playerRow.points} pts
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="champ-banner-actions">
                    <GameButton
                      variant="primary"
                      size="lg"
                      icon={<Play size={18} />}
                      onClick={handleContinue}
                      disabled={applyingChampionship}
                      data-testid="champ-continue"
                    >
                      {applyingChampionship
                        ? 'PREPARANDO…'
                        : `CONTINUAR RODADA ${currentRound.roundIndex + 1}/${CHAMPIONSHIP_ROUND_COUNT}`}
                    </GameButton>
                    <GameButton
                      variant="ghost"
                      size="md"
                      icon={<X size={16} />}
                      className="champ-btn-danger-ghost"
                      onClick={() => setConfirm({ kind: 'abandon' })}
                      disabled={applyingChampionship}
                      data-testid="champ-abandon"
                    >
                      ABANDONAR
                    </GameButton>
                  </div>
                </section>

                {renderChampionshipCalendar(championshipHere)}

                <div className="champ-two-col">
                  <GamePanel
                    padding="sm"
                    scroll
                    className="champ-panel champ-standings-panel"
                    icon={<ListOrdered size={15} />}
                    title="CLASSIFICAÇÃO"
                    actions={<span className="champ-mini-count">5 PILOTOS</span>}
                  >
                    {renderStandings()}
                  </GamePanel>
                  <GamePanel
                    padding="sm"
                    className="champ-panel champ-grid-panel"
                    icon={<Users size={15} />}
                    title={`GRID · RODADA ${currentRound.roundIndex + 1}`}
                    actions={<span className="champ-mini-count">5 CARROS</span>}
                  >
                    <ol className="champ-grid-list" data-testid="champ-grid-current">
                      {renderGridRows(currentRound.npcLineup, championshipHere.playerCarId)}
                    </ol>
                  </GamePanel>
                </div>
                {renderRules()}
              </div>
            )}

            {viewKind === 'completed' && championshipHere && (
              <div className="champ-overview">
                <section
                  className="champ-banner is-completed"
                  data-testid="champ-banner"
                  data-champ-class={championshipHere.classId}
                  data-champ-status={championshipHere.status}
                >
                  <div className="champ-banner-copy">
                    <span className="ui-kicker champ-banner-kicker">
                      <Trophy size={13} aria-hidden="true" /> CLASSE {championshipHere.classId} ·
                      CONCLUÍDO
                    </span>
                    <h2 className="champ-champion-line">
                      <Trophy size={24} aria-hidden="true" />
                      <span>
                        CAMPEÃO:{' '}
                        <span className="champ-champion-name">{champion?.driverName ?? '—'}</span>
                      </span>
                      <span className="champ-champion-pts">· {champion?.points ?? 0} pts</span>
                      {champion?.isPlayer && (
                        <span className="ui-badge ui-badge--positive">Você</span>
                      )}
                    </h2>
                    {playerRow && playerPosition !== null && (
                      <div className="champ-banner-meta">
                        <span>Sua campanha</span>
                        <span aria-hidden="true">·</span>
                        <span className="champ-banner-you">
                          Você: {playerPosition}º · {playerRow.points} pts
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="champ-banner-actions">
                    <GameButton
                      variant="primary"
                      size="lg"
                      icon={<RotateCcw size={18} />}
                      onClick={handleNewChampionship}
                      disabled={applyingChampionship}
                      data-testid="champ-new"
                    >
                      NOVO CAMPEONATO
                    </GameButton>
                    <GameButton
                      variant="ghost"
                      size="md"
                      icon={<Trash2 size={16} />}
                      className="champ-btn-danger-ghost"
                      onClick={() => setConfirm({ kind: 'clear-result' })}
                      disabled={applyingChampionship}
                      data-testid="champ-abandon"
                    >
                      APAGAR RESULTADO
                    </GameButton>
                  </div>
                </section>

                {renderChampionshipCalendar(championshipHere)}

                <div className="champ-two-col">
                  <GamePanel
                    padding="sm"
                    scroll
                    className="champ-panel champ-standings-panel"
                    icon={<ListOrdered size={15} />}
                    title="CLASSIFICAÇÃO FINAL"
                    actions={<span className="champ-mini-count">5 PILOTOS</span>}
                  >
                    {renderStandings()}
                  </GamePanel>
                  <GamePanel
                    padding="sm"
                    className="champ-panel champ-campaign-panel"
                    icon={<Trophy size={15} />}
                    title="SUA CAMPANHA"
                  >
                    <div className="champ-campaign-grid">
                      <div className="champ-campaign-stat is-highlight">
                        <span className="champ-campaign-stat-label">POSIÇÃO FINAL</span>
                        <span className="champ-campaign-stat-value">
                          {playerPosition !== null ? `${playerPosition}º` : '—'}
                        </span>
                      </div>
                      <div className="champ-campaign-stat">
                        <span className="champ-campaign-stat-label">PONTOS</span>
                        <span className="champ-campaign-stat-value">
                          {playerRow?.points ?? 0}
                        </span>
                      </div>
                      <div className="champ-campaign-stat">
                        <span className="champ-campaign-stat-label">VITÓRIAS</span>
                        <span className="champ-campaign-stat-value">
                          {playerRow?.wins ?? 0}
                        </span>
                      </div>
                      <div className="champ-campaign-stat">
                        <span className="champ-campaign-stat-label">VOLTAS RÁPIDAS</span>
                        <span className="champ-campaign-stat-value">
                          {playerRow?.fastestLaps ?? 0}
                        </span>
                      </div>
                    </div>
                  </GamePanel>
                </div>
                {renderRules()}
              </div>
            )}
          </main>
        </div>
      </div>

      <GameModal
        open={modalConfig !== null}
        onClose={() => {
          if (!applyingChampionship) setConfirm(null);
        }}
        size="sm"
        className="champ-modal"
        title={modalConfig?.title ?? ''}
        eyebrow={modalConfig?.eyebrow}
        description={modalConfig?.description}
        icon={modalConfig?.icon}
        initialFocusRef={cancelRef}
        closeOnBackdrop={!applyingChampionship}
        closeOnEsc={!applyingChampionship}
        footer={
          modalConfig ? (
            <>
              <GameButton
                ref={cancelRef}
                variant="ghost"
                size="md"
                onClick={() => setConfirm(null)}
                disabled={applyingChampionship}
                data-testid={modalConfig.cancelTestId}
              >
                CANCELAR
              </GameButton>
              <GameButton
                variant={modalConfig.confirmVariant}
                size="md"
                onClick={modalConfig.onConfirm}
                disabled={applyingChampionship}
                data-testid={modalConfig.confirmTestId}
              >
                {modalConfig.confirmLabel}
              </GameButton>
            </>
          ) : null
        }
      />

      {applyingChampionship && (
        <div
          className="champ-applying"
          role="status"
          aria-live="polite"
          data-testid="champ-applying"
        >
          <div className="champ-applying-card">
            <span className="champ-applying-spinner" aria-hidden="true">
              <LoaderCircle size={24} />
            </span>
            <div className="champ-applying-copy">
              <strong className="champ-applying-title">PREPARANDO RODADA…</strong>
              {applyingContext && (
                <span className="champ-applying-sub">
                  Classe {applyingContext.classId} · Rodada {applyingContext.roundNumber}/
                  {CHAMPIONSHIP_ROUND_COUNT} · {applyingContext.circuitName}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ClassesPanel;
