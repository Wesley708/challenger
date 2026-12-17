import React from 'react';

export function Kbd({
  children,
  tone = 'default',
}: {
  children: React.ReactNode;
  tone?: 'default' | 'gold' | 'dark';
}) {
  return (
    <kbd className={`ch-kbd${tone === 'gold' ? ' is-gold' : tone === 'dark' ? ' is-dark' : ''}`}>
      {children}
    </kbd>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  icon,
  ariaLabel,
}: {
  checked: boolean;
  onChange: () => void;
  label: React.ReactNode;
  icon?: React.ReactNode;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onChange}
      className="ch-toggle-row"
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
        {icon}
        {label}
      </span>
      <span className={`ch-toggle${checked ? ' is-on' : ''}`} aria-hidden="true">
        <span className="ch-toggle-knob" />
      </span>
    </button>
  );
}

interface KeyRow {
  keys: string[];
  action: string;
  note?: string;
}

const DRIVING_KEYS: KeyRow[] = [
  { keys: ['W', '↑'], action: 'Acelerar' },
  { keys: ['S', '↓'], action: 'Frear / ré' },
  { keys: ['A', 'D', '←', '→'], action: 'Virar' },
  { keys: ['Espaço'], action: 'Freio de mão' },
  { keys: ['Shift', 'N'], action: 'Nitro', note: 'ou 2× W' },
  { keys: ['R'], action: 'Acelerada em ponto morto' },
  { keys: ['F', 'Z'], action: 'Subir / descer marcha', note: 'manual' },
];

const GAME_KEYS: KeyRow[] = [
  { keys: ['Enter'], action: 'Iniciar largada / Revanche' },
  { keys: ['Esc'], action: 'Pausa · Menu · Voltar' },
  { keys: ['C'], action: 'Trocar câmera' },
  { keys: ['M'], action: 'Modo de condução' },
  { keys: ['L'], action: 'Faróis' },
  { keys: ['B'], action: 'Buzina' },
  { keys: ['U'], action: 'Recuperar na pista' },
  { keys: ['Q', 'E'], action: 'Horário −1h / +1h' },
  { keys: ['G'], action: 'Qualidade gráfica' },
];

function KeyTable({ rows, caption }: { rows: KeyRow[]; caption: string }) {
  return (
    <table className="ch-keys-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Tecla</th>
          <th scope="col">Ação</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.action}>
            <td>
              {row.keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </td>
            <td>
              <span className="ch-keys-action">{row.action}</span>
              {row.note ? (
                <span style={{ color: 'var(--ch-dim)', marginLeft: 6, fontSize: 10 }}>{row.note}</span>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ControlsTable({ mode = 'all' }: { mode?: 'all' | 'driving' | 'game' }) {
  return (
    <div className="ch-grid-2 ch-keys-grid" style={{ alignItems: 'start' }}>
      {mode !== 'game' && (
        <div>
          <div className="ch-card-title" style={{ marginBottom: 4 }}>
            Na pista
          </div>
          <KeyTable rows={DRIVING_KEYS} caption="Controles de pilotagem" />
        </div>
      )}
      {mode !== 'driving' && (
        <div>
          <div className="ch-card-title" style={{ marginBottom: 4 }}>
            No jogo
          </div>
          <KeyTable rows={GAME_KEYS} caption="Atalhos do jogo" />
        </div>
      )}
    </div>
  );
}
