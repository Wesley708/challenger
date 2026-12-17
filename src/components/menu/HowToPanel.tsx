import React from 'react';
import { CircleHelp, Flag, Gauge, Map as MapIcon, Sparkles, Trophy, Users, Zap } from 'lucide-react';
import { MAPS, MAP_IDS } from '../../engine/world/mapDefs';
import { ControlsTable } from './ui';

const CIRCUIT_NAMES = MAP_IDS.map((id) => MAPS[id]?.name).filter(Boolean);
const CIRCUIT_LIST =
  CIRCUIT_NAMES.length > 1
    ? `${CIRCUIT_NAMES.slice(0, -1).join(', ')} e ${CIRCUIT_NAMES[CIRCUIT_NAMES.length - 1]}`
    : (CIRCUIT_NAMES[0] ?? '');

export function HowToPanel({ onPlay }: { onPlay: () => void }) {
  return (
    <div className="ch-stack">
      <div className="ch-panel-head">
        <div>
          <h2 className="ch-panel-title">
            Como <em>jogar</em>
          </h2>
          <p className="ch-panel-desc">
            Corrida arcade de 3 voltas contra 4 rivais de IA, com ciclo dia/noite e 5 carros.
          </p>
        </div>
        <span className="ch-chip is-gold">
          <CircleHelp size={12} /> Guia rápido
        </span>
      </div>

      <div className="ch-grid-2 ch-howto-grid">
        <div className="ch-card">
          <div className="ch-card-head">
            <span className="ch-card-title">
              <Flag /> Objetivo
            </span>
          </div>
          <ul className="ch-howto-steps">
            <li className="ch-howto-step">
              <span className="ch-howto-num">1</span>
              <span>
                Largue no <b>grid</b> após o semáforo de 5 luzes e complete <b>3 voltas</b>.
              </span>
            </li>
            <li className="ch-howto-step">
              <span className="ch-howto-num">2</span>
              <span>
                Termine na frente dos <b>4 rivais</b>. A classificação aparece ao vivo no minimapa e no
                topo da tela.
              </span>
            </li>
            <li className="ch-howto-step">
              <span className="ch-howto-num">3</span>
              <span>
                Use <b>nitro</b> nas retas e o <b>freio de mão</b> para fazer o carro girar nas curvas.
              </span>
            </li>
            <li className="ch-howto-step">
              <span className="ch-howto-num">4</span>
              <span>
                Ficou fora da pista? <b>U</b> recupera o carro na pista sem reiniciar a corrida.
              </span>
            </li>
          </ul>
        </div>

        <div className="ch-card">
          <div className="ch-card-head">
            <span className="ch-card-title">
              <Sparkles /> Modos & recursos
            </span>
          </div>
          <ul className="ch-howto-steps">
            <li className="ch-howto-step">
              <span className="ch-howto-num">
                <Gauge size={11} />
              </span>
              <span>
                <b>Modo de condução (M):</b> Normal, Sport e Drift — muda a aderência e a resposta do chassi.
              </span>
            </li>
            <li className="ch-howto-step">
              <span className="ch-howto-num">
                <Zap size={11} />
              </span>
              <span>
                <b>Nitro:</b> Shift/N ou toque duplo no acelerador. Enche com o tempo e recupera velocidade
                máxima.
              </span>
            </li>
            <li className="ch-howto-step">
              <span className="ch-howto-num">
                <Users size={11} />
              </span>
              <span>
                <b>Rivais:</b> 8 presets oficiais de IA + painel de tuning para calibrar a dificuldade.
              </span>
            </li>
            <li className="ch-howto-step">
              <span className="ch-howto-num">
                <MapIcon size={11} />
              </span>
              <span>
                <b>Circuitos:</b> {MAP_IDS.length} traçados — {CIRCUIT_LIST}. Troque no painel{' '}
                <b>Circuitos</b> do menu; a pista e o cenário recarregam ao aplicar.
              </span>
            </li>
            <li className="ch-howto-step">
              <span className="ch-howto-num">
                <Trophy size={11} />
              </span>
              <span>
                <b>Garagem & ajustes:</b> 5 carros, qualidade gráfica, câmeras, hora do dia e áudio.
              </span>
            </li>
          </ul>
        </div>
      </div>

      <div className="ch-card">
        <div className="ch-card-head">
          <span className="ch-card-title">Controles de teclado</span>
          <span className="ch-card-hint">Também há controles de toque na tela (setas, volante, barra ou giroscópio)</span>
        </div>
        <ControlsTable />
      </div>

      <div className="ch-row" style={{ gap: 8 }}>
        <button type="button" className="ch-btn is-gold ch-grow" onClick={onPlay}>
          <Flag /> Entendi — jogar agora
        </button>
      </div>
    </div>
  );
}
