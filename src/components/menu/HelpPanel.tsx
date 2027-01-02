import { useEffect, useRef, type KeyboardEvent } from 'react';
import { BookOpen, ChevronLeft, Info } from 'lucide-react';
import { GameButton, GamePanel } from '../ui';
import type { HelpTab } from './types';

export interface HelpPanelProps {
  tab: HelpTab;
  onSelectTab: (tab: HelpTab) => void;
  onBack: () => void;
}

interface KeyRow {
  keys: string[];
  action: string;
}

const TRACK_KEYS: KeyRow[] = [
  { keys: ['W', '↑'], action: 'Acelerar' },
  { keys: ['S', '↓'], action: 'Frear / ré' },
  { keys: ['A', 'D', '←', '→'], action: 'Virar' },
  { keys: ['Espaço'], action: 'Freio de mão' },
  { keys: ['F', 'Z'], action: 'Marchas (manual)' },
  { keys: ['R'], action: 'Acelerada em ponto morto' },
];

const GAME_KEYS: KeyRow[] = [
  { keys: ['Enter'], action: 'Largar / confirmar' },
  { keys: ['Esc'], action: 'Pausa / voltar' },
  { keys: ['C'], action: 'Câmera' },
  { keys: ['U'], action: 'Recuperar' },
  { keys: ['X'], action: 'Desvirar' },
];

const STEPS: { title: string; text: string }[] = [
  { title: 'Escolha a classe', text: 'A, B ou C no Campeonato.' },
  { title: 'Prepare o carro', text: 'Selecione o modelo na Garagem.' },
  { title: 'Largue na grade', text: 'Enter inicia a contagem.' },
  { title: 'Pontue e avance', text: 'Dispute as 3 rodadas.' },
];

function KeyList({ rows }: { rows: KeyRow[] }) {
  return (
    <ul className="cr-help__keys">
      {rows.map((row) => (
        <li key={row.action} className="cr-help__key-row">
          <span className="cr-help__key-combo">
            {row.keys.map((key) => (
              <kbd key={key} className="ui-kbd">
                {key}
              </kbd>
            ))}
          </span>
          <span className="cr-help__key-action">{row.action}</span>
        </li>
      ))}
    </ul>
  );
}

export function HelpPanel({ tab, onSelectTab, onBack }: HelpPanelProps) {
  const tabHelpRef = useRef<HTMLButtonElement>(null);
  const tabCreditsRef = useRef<HTMLButtonElement>(null);

  const handleTabsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: HelpTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'End') next = 'credits';
    else if (event.key === 'ArrowLeft' || event.key === 'Home') next = 'help';
    if (!next) return;
    event.preventDefault();
    onSelectTab(next);
    (next === 'credits' ? tabCreditsRef.current : tabHelpRef.current)?.focus({
      preventScroll: true,
    });
  };

  useEffect(() => {
    const timer = window.requestAnimationFrame(() => {
      const target = tab === 'credits' ? tabCreditsRef.current : tabHelpRef.current;
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(timer);
    // Apenas na montagem do painel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="cr-page cr-help-page" data-testid="help-panel">
      <div className="cr-page__inner cr-help">
        <header className="cr-page__head">
          <div className="cr-page__head-left">
            <GameButton
              variant="ghost"
              size="md"
              icon={<ChevronLeft size={18} />}
              onClick={onBack}
              data-testid="back-btn"
            >
              Voltar
            </GameButton>
            <h1 className="cr-page__title">AJUDA</h1>
          </div>
        </header>

        <div
          className="ui-tabs cr-help__tabs"
          role="tablist"
          aria-label="Ajuda e créditos"
          onKeyDown={handleTabsKeyDown}
        >
          <button
            ref={tabHelpRef}
            type="button"
            role="tab"
            id="help-tab-help"
            className="ui-tab"
            aria-selected={tab === 'help'}
            aria-controls="help-panel-help"
            tabIndex={tab === 'help' ? 0 : -1}
            data-testid="help-tab-help"
            onClick={() => onSelectTab('help')}
          >
            Ajuda
          </button>
          <button
            ref={tabCreditsRef}
            type="button"
            role="tab"
            id="help-tab-credits"
            className="ui-tab"
            aria-selected={tab === 'credits'}
            aria-controls="help-panel-credits"
            tabIndex={tab === 'credits' ? 0 : -1}
            data-testid="help-tab-credits"
            onClick={() => onSelectTab('credits')}
          >
            Créditos
          </button>
        </div>

        <div className="cr-help__body">
          {tab === 'help' ? (
            <div
              id="help-panel-help"
              role="tabpanel"
              aria-labelledby="help-tab-help"
              className="cr-help__panel cr-help__panel--help"
            >
              <GamePanel
                as="section"
                title="COMO JOGAR"
                icon={<BookOpen size={18} />}
                accent="accent"
                padding="md"
                className="cr-help__card"
              >
                <p className="cr-help__lead">3 voltas · 4 rivais · vença por posição</p>
                <ol className="cr-help__steps">
                  {STEPS.map((step, index) => (
                    <li key={step.title} className="cr-help__step">
                      <span className="cr-help__step-num" aria-hidden="true">
                        {index + 1}
                      </span>
                      <span className="cr-help__step-text">
                        <strong>{step.title}</strong>
                        <span>{step.text}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </GamePanel>

              <GamePanel
                as="section"
                title="CONTROLES"
                icon={<Info size={18} />}
                accent="steel"
                padding="md"
                className="cr-help__card"
              >
                <div className="cr-help__keys-grid">
                  <div>
                    <span className="cr-field-label">Na pista</span>
                    <KeyList rows={TRACK_KEYS} />
                  </div>
                  <div>
                    <span className="cr-field-label">No jogo</span>
                    <KeyList rows={GAME_KEYS} />
                  </div>
                </div>
              </GamePanel>
            </div>
          ) : (
            <div
              id="help-panel-credits"
              role="tabpanel"
              aria-labelledby="help-tab-credits"
              className="cr-help__panel"
            >
              <GamePanel
                as="section"
                title="CRÉDITOS"
                icon={<Info size={18} />}
                accent="accent"
                padding="md"
                className="cr-help__card cr-help__credits"
              >
                <ul className="cr-help__credits-list">
                  <li>
                    <strong>Classic Racing</strong> — jogo de corrida por classes com 40 carros, 3
                    circuitos e campeonatos A/B/C.
                  </li>
                  <li>
                    <strong>Som dos motores</strong> — derivado da biblioteca ACF-3 (ACF-Team, licença
                    MIT).
                  </li>
                  <li>
                    <strong>Modelos 3D e texturas</strong> — créditos e licenças individuais em{' '}
                    <code>public/models/*_CREDITS.md</code> e{' '}
                    <code>public/assets/models/*_CREDITS.md</code> (CC0 / CC-BY quando indicado).
                  </li>
                  <li>
                    <strong>Tecnologia</strong> — Babylon.js, React, Vite e Havok.
                  </li>
                </ul>
              </GamePanel>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default HelpPanel;
