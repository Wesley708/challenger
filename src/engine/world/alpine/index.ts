// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — 3º mapa "Pico Glacial" (Alpes nevados) — paisagens e diversão
//
// MÓDULO NOVO (AGENTE ALPES-2). Não substitui nem edita a fundação do ALPES-1
// (`mapDefs.ts`, `mapLayout.ts`, `world/alpineTheme.ts`, `world/worldMap.ts`,
// `dayNightSky.ts`, `worldTextures.ts`, `worldMeshUtils.ts`, `studioScene.ts`,
// `npcRacers.ts`) nem o menu do ALPES-3. Tudo aqui é procedural, flat-shaded,
// vertex-coloured, e posicionado por PROGRESSO na pista (0 = linha de chegada,
// cresce no sentido da corrida; `FINISH_T` do mapLayout) + OFFSET LATERAL em m
// (+ = para FORA do anel da pista; − = para o miolo), nunca por coordenadas
// fixas — se o traçado final do ALPES-1 mudar, tudo acompanha (âncoras em retas
// usam `straightestAround`, em curvas `curviestAround`, e todo sítio passa por
// `siteAtClear`/`roadClear`: ≥ 22–36 m da linha central pela distância EXATA
// aos 600 waypoints, pois `distToRoadXZ` satura em 22 m).
//
// USO NO worldMap.ts (ramo isAlpine):
//
//   import { buildAlpineScenery } from './alpine';
//   ...
//   const alpineScenery = buildAlpineScenery(scene, worldRoot, {
//     shadowGenerator: shadowGen,   // opcional (null/undefined = sem sombras; veja nota)
//     isMobile,                     // opcional (menos pinheiros/cabines/flocos, sem bunting)
//   });
//   for (let i = 0; i < alpineScenery.shadowCasters.length; i++) {
//     shadowCasters.push(alpineScenery.shadowCasters[i]);
//   }
//   alpineDynamicUpdaters.push(alpineScenery.update);
//   // ... e excluir a subárvore `alpineSceneryRoot` do freezeStaticSubtree
//   //     (nós dinâmicos: cabines do teleférico, fumaça, neve caindo, janelas).
//
// API:
//   buildAlpineScenery(scene: Scene, worldRoot: TransformNode, options?):
//     { shadowCasters: Mesh[]; update: (dtSec: number, elapsedSec: number) => void }
//
//   - `shadowCasters` (4): malha dos chalés, refúgio, torres+estações do
//     teleférico e o arco de gelo. Se `options.shadowGenerator` for passado o
//     módulo já chama `addShadowCaster` (registrar de novo no chamador é inofensivo).
//   - `update(dtSec, elapsedSec)`: cabines do teleférico (sobe/desce em sentidos
//     opostos, com parada curta nas estações), fumaça das chaminés/lareiras e
//     flocos de neve em volta da câmera (`scene.activeCamera.globalPosition`).
//     ZERO alocações por frame (buffers thin-instance reescritos in-place).
//   - Dispose: nada a fazer — tudo pende de `TransformNode('alpineSceneryRoot')`,
//     filho de `worldRoot`, e cai junto com o scene dispose.
//   - Guard: se `getActiveMapId() !== 'alpine'` retorna `{ shadowCasters: [],
//     update: noop }`.
//
// POSIÇÕES (progresso a partir da linha de chegada; lateral em m, + = PARA FORA):
//   Placa "PICO GLACIAL"     : p≈0.032 / lateral +24  (4.4×1.32 m, 4 postes de
//                              madeira com neve; subtítulo "CIRCUITO ALPINO · 3,5 KM")
//   Vila do Chalé            : reta mais reta em torno de p≈0.305 (janela ±0.04),
//                              5 chalés em +52..+69 m, fwd −40..+48 m (frente p/ pista)
//   Refúgio Pico Glacial     : mesma reta, fwd +82 m / lateral +58 (2 andares 17.5×11 m,
//                              varanda, letreiro iluminado, 2 chaminés, 3 toneis-lareira)
//   Postes + luzes + bunting : lateral +31, fwd −62..+104 (8 postes; 5 no mobile)
//   Arco de Gelo             : curva mais fechada em torno de p≈0.478 (janela ±0.03),
//                              lateral +42, virado para quem chega (vão 17 m, 12.5 m
//                              de altura, gelo translúcido + gelo pendurado + neve)
//   Teleférico               : reta mais reta em torno de p≈0.635 (janela ±0.045);
//                              estação vale p≈0.635 / +56 m / fwd −58 → estação cume
//                              / +148 m / fwd +52 (cabo ~140 m, 4 torres de 14–26 m,
//                              2 cabos em catenária, 6 cabines vermelhas/amarelas)
//   Lago Congelado           : lê `water` do mapDefs (kind 'lake': x,z,width,depth);
//                              complementos SÓ na margem, FORA da elipse d'água
//                              (≥1.13× o raio + 3.5 m) e ≥36 m da pista: boneco de
//                              neve + trenó + 2–3 cabanas de pesca + patinação/
//                              pegadas estáticas. Sem lago no mapa → clareira a 60–90 m.
//   Placas rústicas          : "VILA DO CHALÉ →" p≈0.248/+25; "LAGO CONGELADO ↓"
//                              p≈0.372/−25; "TELEFÉRICO →" p≈0.575/+25
//   Pinheiros nevados        : 7 moitas heróis (p 0.10/+32, 0.215/−31, 0.365/−33,
//                              0.535/+32, 0.70/+34, 0.83/−30, 0.935/+31; 8–9 pés cada,
//                              raio 14–15 m) + 4 cinturões distantes (lateral ±84..92,
//                              11–12 pés, raio 24–26 m) — thin-instanced, 2 variantes
//                              (8.2 m e 5.4 m)
//   Pilhas de neve           : fora de 9 curvas (p 0.08/0.16/0.235/0.39/0.478/
//                              0.56/0.592/0.77/0.892), lateral ~26–28, 2 por curva
//                              (thin-instanced, blocos facetados)
//   Pista de esqui           : curva em torno de p≈0.16: 3 bandeirinhas de slalom
//                              (lateral 35–44) + canhão de neve baixo (lateral 30,
//                              fwd +12) com monte de neve
//   Neve caindo              : 420 flocos (140 no mobile) thin-instanced, caixa
//                              70×40×70 m seguindo a câmera, vento (+0.86,+0.51)
//
// CUSTOS (desktop, medidos no preview): ~25–30 malhas, ~10–14k tris únicos
// (thin instances de pinheiros/neve/pilhas reaproveitam a mesma geometria),
// 9 materiais, 4 shadow casters, 4 DynamicTextures pequenas (letreiro do refúgio
// 768×192, 4 placas 512×160). Mobile: menos instâncias e sem bunting.
// ————————————————————————————————————————————————————————————————————————————
import { Mesh, Scene, ShadowGenerator, TransformNode } from '@babylonjs/core';
import { getActiveMapId } from '../mapDefs';
import { GeoBuilder } from './geometry';
import {
  createGlowPBR,
  createIcePBR,
  createSmokeMat,
  createSnowflakeMat,
  createVertexColorPBR,
} from './materials';
import { buildVillage } from './village';
import { buildCableCar } from './cablecar';
import { buildIceArch } from './icearch';
import { buildPines } from './pines';
import { buildLake } from './lake';
import { buildRoadSigns, buildSkiProps, buildSnowPiles } from './props';
import { buildSmoke } from './smoke';
import { buildSnowfall } from './snowfall';

export interface AlpineSceneryOptions {
  shadowGenerator?: ShadowGenerator | null;
  isMobile?: boolean;
  isUnderMountain?: (x: number, z: number, margin?: number) => boolean;
}

export interface AlpineSceneryHandle {
  shadowCasters: Mesh[];
  update: (dtSec: number, elapsedSec: number) => void;
}

export function buildAlpineScenery(
  scene: Scene,
  worldRoot: TransformNode,
  options: AlpineSceneryOptions = {},
): AlpineSceneryHandle {
  const shadowCasters: Mesh[] = [];
  const noop = (): void => {};

  // Safety: never dress another map with alpine landmarks.
  if (getActiveMapId() !== 'alpine') {
    return { shadowCasters, update: noop };
  }

  const isMobile = options.isMobile ?? false;
  const shadowGenerator = options.shadowGenerator ?? null;

  const root = new TransformNode('alpineSceneryRoot', scene);
  root.parent = worldRoot;

  // Shared materials
  const vcMat = createVertexColorPBR(scene, 'alpineSceneryVCMat', { envIntensity: 0.3 });
  // Warm window panes (amber, emissive → glow at night) and lanterns / fire (brighter)
  const windowMat = createGlowPBR(scene, 'alpineWindowGlowMat', '#ffb347', 0.95);
  const warmMat = createGlowPBR(scene, 'alpineWarmGlowMat', '#ffc46a', 1.25);
  // Translucent ice for the ice arch
  const iceMat = createIcePBR(scene, 'alpineIceMat', 0.72);
  const smokeMat = createSmokeMat(scene, 'alpineSmokeMat');
  const flakeMat = createSnowflakeMat(scene, 'alpineSnowflakeMat', 0.86);

  // Shared emissive builders (finalized once, after every builder added its panes)
  const winBuf = new GeoBuilder();
  const warmBuf = new GeoBuilder();

  // (1) Alpine village: 5 chalets + refuge + string lights + fire barrels
  const village = buildVillage(scene, root, vcMat, winBuf, warmBuf, shadowCasters, shadowGenerator, isMobile);

  // (2) Gondola lift on the long straight (uses warmBuf for its station windows)
  const cable = buildCableCar(scene, root, vcMat, warmBuf, shadowCasters, shadowGenerator, isMobile);

  // (3) Translucent ice arch beside a curve
  buildIceArch(scene, root, vcMat, iceMat, shadowCasters, shadowGenerator);

  // (4) Snowy pine groves (thin-instanced)
  buildPines(scene, root, vcMat, isMobile, options.isUnderMountain);

  // (5) Frozen lake shore dressing (ice-fishing huts, sled, snowman, skate rings)
  buildLake(scene, root, vcMat, warmBuf, isMobile);

  // (6) Roadside wood signs, snow piles along the curves, ski playground
  buildRoadSigns(scene, root, vcMat, isMobile);
  buildSnowPiles(scene, root, vcMat, isMobile);
  buildSkiProps(scene, root, vcMat, isMobile);

  // Emissive meshes (all windows / lanterns / embers merged)
  if (winBuf.triCount > 0) {
    winBuf.finalize('alpineWindowsGlow', root, windowMat, scene, { receiveShadows: false });
  }
  if (warmBuf.triCount > 0) {
    warmBuf.finalize('alpineWarmLights', root, warmMat, scene, { receiveShadows: false });
  }

  // (7) Animated systems: chimney/ember smoke puffs + falling snow
  const smoke = buildSmoke(scene, root, smokeMat, village.anchors, isMobile);
  const snowfall = buildSnowfall(scene, root, flakeMat, isMobile);

  const update = (dtSec: number, elapsedSec: number): void => {
    cable?.update(dtSec, elapsedSec);
    smoke.update(elapsedSec);
    snowfall.update(elapsedSec);
  };

  return { shadowCasters, update };
}

export default buildAlpineScenery;
