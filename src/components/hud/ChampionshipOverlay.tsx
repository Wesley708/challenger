import React, { useMemo } from 'react';
import { Flag, Trophy } from 'lucide-react';
import { CAR_SPECS } from '../../engine/vehicles/carMechanics';
import { CAR_CLASSES } from '../../engine/vehicles/carClasses';
import {
  CHAMPIONSHIP_ROUND_COUNT,
  getCurrentRound,
  sortStandings,
  type ChampionshipRoundResultEntry,
  type ChampionshipState,
} from '../../engine/race/championship';
import type { RaceStandingEntry } from '../../engine/vehicles/carMechanics';
import '../ui/ui.css';
import './hud.css';
import '../menu/pauseResult.css';

/** Chip superior durante a corrida de campeonato: classe · rodada · circuito. */
export function ChampionshipHudChip({
  championship,
  compact,
}: {
  championship: ChampionshipState;
  compact: boolean;
}) {
  const meta = CAR_CLASSES[championship.classId];
  const round = getCurrentRound(championship);
  if (!round) return null;
  return (
    <div
      className={`cr-hud-chip cr-class-${championship.classId}${compact ? ' is-compact' : ''}`}
      role="status"
      data-testid="champ-hud-chip"
      data-champ-class={championship.classId}
      data-round-index={round.roundIndex}
      style={{ '--cr-class-color': meta.color } as React.CSSProperties}
    >
      <span className="cr-hud-chip-class">CLASSE {championship.classId}</span>
      <span className="cr-hud-chip-sep" aria-hidden="true">
        ·
      </span>
      <span className="cr-hud-chip-round">
        RODADA {round.roundIndex + 1}/{CHAMPIONSHIP_ROUND_COUNT}
      </span>
      {!compact && (
        <>
          <span className="cr-hud-chip-sep" aria-hidden="true">
            ·
          </span>
          <span className="cr-hud-chip-circuit">{round.circuitName}</span>
        </>
      )}
    </div>
  );
}

/**
 * Bloco de campeonato do resultado: cabeçalho da rodada, resumo de pontos do jogador
 * e classificação acumulada. Usado dentro de `RaceResultScreen` (e mantido exportado
 * para compatibilidade de imports legados).
 */
export function ChampionshipFinishCard({
  championship,
  standings,
  compact,
}: {
  championship: ChampionshipState;
  standings: readonly RaceStandingEntry[];
  compact: boolean;
}) {
  const rows = useMemo(() => sortStandings(championship.standings), [championship]);
  // O cartão aparece na tela de chegada: mostra a rodada que ACABOU de ser concluída
  // (currentRound já avançou para a próxima quando o resultado é gravado).
  const lastCompletedIndex = (() => {
    for (let i = championship.rounds.length - 1; i >= 0; i--) {
      if (championship.rounds[i]?.completed) return i;
    }
    return Math.max(0, Math.min(championship.rounds.length - 1, championship.currentRound));
  })();
  const round = championship.rounds[lastCompletedIndex] ?? championship.rounds[0];
  if (!round) return null;
  const meta = CAR_CLASSES[championship.classId];
  const playerRow = rows.find((r) => r.isPlayer);
  const playerIdx = rows.findIndex((r) => r.isPlayer);
  const champion = championship.status === 'completed' ? rows[0] : null;
  const pointsByDriver = new Map<string, ChampionshipRoundResultEntry>();
  for (const npc of round.npcLineup) {
    const res = round.results.find((r) => r.driverId === `npc-${npc.npcId}`);
    if (res) pointsByDriver.set(res.driverId, res);
  }
  const playerRes = round.results.find((r) => r.driverId === 'player');
  if (playerRes) pointsByDriver.set('player', playerRes);
  void standings;

  return (
    <div
      className={`cr-champ-card${compact ? ' is-compact' : ''}`}
      aria-label="Classificação do campeonato"
      data-testid="champ-finish-card"
      data-champ-class={championship.classId}
      data-champ-status={championship.status}
      data-round-index={round.roundIndex}
      style={{ '--cr-class-color': meta.color } as React.CSSProperties}
    >
      <div className="cr-champ-head">
        <span className="cr-champ-kicker">
          <Trophy size={12} aria-hidden="true" /> CAMPEONATO · CLASSE {championship.classId}
        </span>
        <span className="cr-champ-round">
          {championship.status === 'completed' ? (
            <>
              <Flag size={12} aria-hidden="true" /> ENCERRADO
            </>
          ) : (
            <>
              RODADA {round.roundIndex + 1}/{CHAMPIONSHIP_ROUND_COUNT} · {round.circuitName}
            </>
          )}
        </span>
      </div>

      {champion && (
        <div className="cr-champ-champion" data-testid="champ-finish-champion">
          CAMPEÃO · CLASSE {championship.classId}: <strong>{champion.driverName}</strong>
        </div>
      )}

      <div className="cr-champ-round-line">
        {playerRes ? (
          <>
            SUA RODADA: <strong>{playerRes.position}º</strong> · +{playerRes.totalPoints} pts
            {playerRes.fastestLapBonus > 0 && (
              <span className="cr-champ-vr"> · +{playerRes.fastestLapBonus} VR</span>
            )}
          </>
        ) : (
          <span>PONTOS: 10·7·5·3·2·1 · +1 VR</span>
        )}
      </div>

      <ol className="cr-champ-list" data-testid="champ-finish-standings">
        {rows.map((row, idx) => {
          const roundRes = pointsByDriver.get(row.driverId);
          return (
            <li
              key={row.driverId}
              className={`cr-champ-row${row.isPlayer ? ' is-player' : ''}`}
              data-driver-id={row.driverId}
              data-points={row.points}
              data-testid="result-champ-row"
            >
              <span className="cr-champ-pos">{idx + 1}º</span>
              <span className="cr-champ-driver">
                {row.driverName}
                <small> · {CAR_SPECS[row.carId]?.shortName ?? row.carId}</small>
              </span>
              {roundRes ? (
                <span className="cr-champ-gain">
                  {roundRes.position}º +{roundRes.totalPoints}
                </span>
              ) : null}
              <span className="cr-champ-pts">{row.points}</span>
            </li>
          );
        })}
      </ol>

      {playerRow && (
        <div className="cr-champ-foot">
          Você: {playerIdx >= 0 ? playerIdx + 1 : '—'}º · {playerRow.points} pts
        </div>
      )}
    </div>
  );
}
