// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — 2º mapa "Cânion Vermelho" (paisagens + diversão)
//
// MÓDULO NOVO (AGENTE MAPA-2 / METADE B). Não substitui nem edita
// `world/desertScenery.ts` (fundação do MAPA-1: terreno, horizonte, flora base).
// Tudo aqui é procedural, flat-shaded, vertex-coloured, e posicionado por
// PROGRESSO na pista (0 = linha de chegada; `FINISH_T` do mapLayout), nunca por
// coordenadas fixas — se o traçado do deserto mudar, tudo acompanha.
//
// USO NO worldMap.ts:
//
//   import { buildDesertScenery } from './desert';
//   ...
//   if (isDesert) {
//     const scenery = buildDesertScenery(scene, worldRoot, {
//       shadowGenerator: shadowGen,   // opcional (null/undefined = sem sombras)
//       isMobile,                     // opcional (menos turbinas/balões/tufos)
//     });
//     shadowCasters.push(...scenery.shadowCasters);
//     desertSceneryUpdate = scenery.update; // chamar no loop: scenery.update(dtSec, elapsedSec)
//   }
//
// API:
//   buildDesertScenery(scene: Scene, worldRoot: TransformNode, options?):
//     { shadowCasters: Mesh[]; update: (dtSec: number, elapsedSec: number) => void }
//
//   - `shadowCasters`: mesas (6), arco (1), torres+rotores das turbinas (até 16),
//     posto/outdoor/placa (3). Registre no seu ShadowGenerator (ou passe
//     `options.shadowGenerator`, que já os adiciona via addShadowCaster).
//   - `update(dtSec, elapsedSec)`: rotação das pás (velocidades/fases distintas),
//     deriva lenta dos balões, redemoinhos de poeira e respiração sutil do neon.
//     ZERO alocações por frame; `dtSec` não é usado (fases vêm de elapsedSec).
//   - Dispose: nada a fazer — todas as malhas são parenteadas a um
//     TransformNode filho de `worldRoot` e caem junto com o scene dispose.
//
// POSIÇÕES (progresso na pista, offset lateral em m; + = PARA FORA do anel):
//   Mesas monumentais  : p=0.145/140 (largada/T1), 0.205/112 (norte),
//                        0.335/110 (nordeste), 0.500/110 (leste — postal da Reta das Mesas),
//                        0.640/108 (sul), 0.905/145 (poente) — h=52..70 m, largura 108..140 m
//   Arco do Cânion     : p=0.255 / 50  (virado para quem chega; placa "ARCO DO CÂNION" 13 m à frente)
//   Parque eólico      : 8 turbinas entre p=0.458..0.528, lateral -105/-123/-141
//                        (planalto interno; visíveis no horizonte desde a Reta das Mesas t≈0.42)
//   Posto/Diner 66     : p=0.125 / 56  (pátio 56×36 m; outdoor em p=0.108/37;
//                        placa verde "CÂNION VERMELHO · 3 km" em p=0.082/23)
//   Balões de ar quente: p=0.29/-110 (h56), 0.54/-120 (h88), 0.67/135 (h62),
//                        0.86/110 (h75)
//   Postes + fios      : p=0.060..0.144, lateral 24 (9 postes, 3 fios/postão)
//   Saguaros heróis    : jardins em p=0.165/29, 0.69/28, 0.84/31, 0.505/-28, 0.90/27
//   Placas rústicas    : p=0.046/24, 0.245/25, 0.873/24
//   Redemoinhos        : p=0.115/88, 0.32/-78, 0.585/62
//   Ossada de boi      : junto ao 3º poste da linha (p≈0.07)
//   Tufos de palha     : ~29 tufos em volta de placas/postes/arco/jardins
//
// Guarda de segurança: todo posicionamento passa por `roadClear(x,z,≥21)`
// (distância EXATA à linha central — `distToRoadXZ` satura em 22 m para células
// distantes da grade) e evita o oásis/boxes internos ficando no anel externo
// ou a ≥100 m do eixo. `mapLayout.ts` precisa estar no mapa 'desert'.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, PBRMaterial, Scene, ShadowGenerator, TransformNode } from '@babylonjs/core';
import { getActiveMapId } from '../mapDefs';
import { createVertexColorPBR } from './materials';
import { buildMesas } from './mesas';
import { buildArch } from './arch';
import { buildWindFarm } from './windfarm';
import { buildRoadStop } from './roadstop';
import { buildBalloons } from './balloons';
import { buildPoles, buildRusticSigns, buildSaguaroGardens, buildTufts } from './props';
import { buildFun } from './fun';

export interface DesertSceneryOptions {
  shadowGenerator?: ShadowGenerator | null;
  isMobile?: boolean;
  isUnderMountain?: (x: number, z: number, margin?: number) => boolean;
}

export interface DesertSceneryHandle {
  shadowCasters: Mesh[];
  update: (dtSec: number, elapsedSec: number) => void;
}

export function buildDesertScenery(
  scene: Scene,
  worldRoot: TransformNode,
  options: DesertSceneryOptions = {},
): DesertSceneryHandle {
  const shadowCasters: Mesh[] = [];
  const noop = (): void => {};

  // Safety: never dress the coast map with desert landmarks.
  if (getActiveMapId() !== 'desert') {
    return { shadowCasters, update: noop };
  }

  const isMobile = options.isMobile ?? false;
  const shadowGenerator = options.shadowGenerator ?? null;
  const isUnderMountain = options.isUnderMountain;

  const root = new TransformNode('desertSceneryRoot', scene);
  root.parent = worldRoot;

  // Shared flat-shaded, vertex-coloured PBR material for almost every prop.
  const vcMat = createVertexColorPBR(scene, 'desertSceneryVCMat', { envIntensity: 0.32 });

  // (1) Monumental mesas (postcard skyline per straight)
  buildMesas(scene, root, vcMat, shadowCasters, shadowGenerator, isUnderMountain);

  // (2) Stone arch + rustic sign
  buildArch(scene, root, vcMat, shadowCasters, shadowGenerator);

  // (3) Wind farm
  const wind = buildWindFarm(scene, root, vcMat, shadowCasters, shadowGenerator, isMobile);

  // (4) Retro road stop + billboard + highway sign
  const stop = buildRoadStop(scene, root, vcMat, shadowCasters, shadowGenerator, isMobile);

  // (5) Hot-air balloons
  const balloons = buildBalloons(scene, root, vcMat, isMobile);

  // (6) Poles + wires + skull, hero saguaros, rustic signs, dry tufts
  buildPoles(scene, root, vcMat, isMobile);
  buildSaguaroGardens(scene, root, vcMat, isMobile);
  buildRusticSigns(scene, root, vcMat, isMobile);
  buildTufts(scene, root, vcMat, isMobile);

  // (7) Dust devils (own translucent material)
  const fun = buildFun(scene, root, isMobile, isUnderMountain);

  const update = (dtSec: number, elapsedSec: number): void => {
    void dtSec;
    wind.update(elapsedSec);
    balloons.update(elapsedSec);
    stop.update(elapsedSec);
    fun.update(elapsedSec);
  };

  return { shadowCasters, update };
}

export default buildDesertScenery;
