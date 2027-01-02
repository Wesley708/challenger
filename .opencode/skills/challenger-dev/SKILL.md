---
name: Challenger Dev
description: Fluxo de trabalho específico do projeto Challenger (Babylon.js 9 + Vite). Use ao alterar renderização, pista, física, HUD, iluminação, áudio ou modelos GLB do jogo: subir/checar o dev server na porta 3000, testar visualmente com screenshot, validar GLB de carros e rodar lint/build.
---

# Challenger Dev

Checklist específico deste repositório. Leia `AGENTS.md` e `CONTEXTO_PROJETO.md` na raiz antes de começar.

## 1. Preparar e checar o servidor
```sh
cd /home/wesley/Documentos/challenger
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/   # 200 = já rodando
# se não estiver: npm run dev   (em background; porta 3000)
```
O dev server costuma já estar aberto pelo usuário — não duplique.

## 2. Loop visual obrigatório
1. Abra `http://localhost:3000/` no navegador (browse no Chrome ou navegador interno).
2. Clique em **Jogar corrida rápida — ir para a grade de largada** (ou entre na garagem para ver o carro parado).
3. Aguarde o carregamento do WebGL (alguns segundos) e capture screenshot.
4. **Olhe o print** e avalie: carro (silhueta, rodas, materiais), pista, montanhas/horizonte, HUD, FPS.
5. Para screenshot em arquivo: `spectacle -b -n -f -o /tmp/opencode/shot.png` e recorte com PIL se precisar.

## 3. Testar um GLB de carro no jogo
- Faça backup: `cp public/models/carro_rally.glb /tmp/opencode/carro_rally.original.glb`.
- Copie o GLB de teste para `public/models/carro_rally.glb`, recarregue a página, rode a corrida, tire print.
- **Restaure o original ao final** e confirme com `git status`.
- Estrutura esperada pelo `carRig.ts`: `BodyShell`, `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR` (pivôs no centro, raio ~0,31 m), frente em +Z, Y-up, metros, rodas tocando `Y=0`.
- Otimização: agrupar peças estáticas por material; manter as 4 rodas separadas; GLB só com o carro (sem câmeras/luzes/estúdio).

## 4. Atmosfera
- Névoa/desfoque das montanhas está **desligado** de propósito: `FOGMODE_NONE`, `getEffectiveFogDensity()=0`, `syncAtmosphericEffects()` sem depth blur/haze, `hazeLayerSpecs=[]`.
- Se o pedido for mexer nisso, confirme com o usuário antes de religar.

## 5. Validação e segurança
```sh
npm run lint    # tsc --noEmit — obrigatório
npm run build   # quando mudar código/config
```
- Antes/depois: `git status --short` e `git diff --stat`; existem muitas mudanças não commitadas do usuário — não reverta nada que você não alterou.
- Não commite sem o usuário pedir.
- Evite rodar tarefas pesadas em paralelo com o jogo aberto (WebGL/CPU).

## 6. Onde mexer
- Cena/iluminação/pós-processo: `src/engine/scene/studioScene.ts` (fog, pipeline, `syncAtmosphericEffects`).
- Pista/montanhas/haze: `src/engine/world/worldMap.ts`.
- Céu/dia-noite: `src/engine/world/dayNightSky.ts`.
- Carros/specs/rig: `src/engine/vehicles/vehicleSpecs.ts`, `carRig.ts`, `carController.ts`.
- Modelos: `public/models/`; scripts geradores: `scripts/`, `tools/`.
