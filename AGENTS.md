# AGENTS.md — Challenger RT Studio

Instruções para agentes que trabalharem neste repositório. Leia também `CONTEXTO_PROJETO.md` (visão geral, pode estar defasado — em caso de dúvida, confie no código) e as skills em `.opencode/skills/`.

## Projeto
- Simulador / estúdio automotivo 3D no navegador: **Vite 8 + React 19 + TypeScript 7 (strict) + Babylon.js 9 + Havok WASM**.
- Entrada: `index.html` → `src/main.tsx` → `src/App.tsx`.
- Motor principal: `src/engine/scene/studioScene.ts`; mundo/pista: `src/engine/world/worldMap.ts`; céu/ciclo dia-noite: `src/engine/world/dayNightSky.ts`; veículos: `src/engine/vehicles/`; áudio: `src/engine/audio/`.
- Modelos em `public/models/*.glb`, texturas/áudio em `public/`. Scripts geradores em `scripts/` e `tools/`.

## Comandos
- Dev server: `npm run dev` (porta **3000**, host `0.0.0.0`). Antes de subir outro, cheque: `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/`.
- Type-check (obrigatório antes de concluir): `npm run lint` (`tsc --noEmit`).
- Build: `npm run build`.
- Não há suíte de testes unitários configurada; a verificação é lint + build + teste visual no navegador.

## Fluxo de teste visual (obrigatório para mudanças de render/UI/carro)
1. Abra `http://localhost:3000/` no navegador (browse/Chrome ou navegador interno).
2. No menu, clique em **Jogar corrida rápida — ir para a grade de largada** para ver o carro e a pista em jogo.
3. Tire screenshot e **olhe a imagem** (não confie só no DOM): HUD, carro, montanhas, iluminação, FPS.
4. Para carros/GLB: o modelo do jogador (slot `carro_rally`) pode ser testado temporariamente, mas **faça backup e restaure** `public/models/carro_rally.glb` ao final — nunca deixe o asset do jogo trocado sem o usuário pedir.
5. Ao terminar, rode `npm run lint` e (se mudou código/config) `npm run build`.
6. Verifique `git status`/`git diff` antes e depois; o workspace costuma ter mudanças não commitadas do usuário — **não reverta nem sobrescreva trabalho alheio**.

## Convenções de modelo 3D (GLB) para o jogo
- glTF 2.0 binário, **Y para cima**, frente para **+Z**, unidades em metros, origem centralizada e pneus tocando `Y = 0`.
- Hierarquia esperada por `src/engine/vehicles/carRig.ts`: `BodyShell` (carroceria), `InteriorGroup` (opcional), `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR` — cada roda com pivô no centro e submalhas filhas; demais peças estáticas agrupadas por material para reduzir draw calls.
- Materiais PBR nomeados (ex.: `Pintura_Carroceria`, `Cromado`, `Vidro_Automotivo`, `Borracha`); low-poly limpo, sem faces soltas/z-fighting.
- O GLB deve conter **apenas o veículo** (sem luzes, câmeras ou estúdio).

## Atmosfera / iluminação
- A névoa foi removida a pedido do usuário: `studioScene.ts` usa `Scene.FOGMODE_NONE`, `getEffectiveFogDensity()` retorna `0`, `syncAtmosphericEffects()` desliga o depth blur/haze do `VolumetricLightSystem`, e `worldMap.ts` não cria camadas `valleyHaze*`. **Não reative névoa/blur atmosférico sem pedido explícito.**

## Blender MCP
- Configurado em `~/.config/opencode/opencode.json` (`uvx mcp-for-blender`) e o addon atualizado é o `blender_mcp.py` (protocolo 23, addon 2.12) do Blender 5.3 Flatpak (`~/.var/app/org.blender.Blender/config/blender/5.3/scripts/addons/`).
- O MCP só responde com o Blender aberto e o addon ativo (auto-start na porta `127.0.0.1:9876`). Para abrir: `flatpak run org.blender.Blender`.
- Ferramentas úteis: `get_addon_status`, `get_scene_info`, `execute_blender_code` (bpy completo) e `look` (screenshots/render de verificação).
- Ao importar/exportar GLB para o jogo, manter a convenção de hierarquia/eixos acima e conferir no engine antes de substituir `public/models/`.

## Skills do projeto (`.opencode/skills/`)
- `game-playtest`, `game-blender`, `game-ui-frontend`, `web-game-foundations`: fluxo geral de jogos.
- `bjs*` (`bjs`, `bjs-feature`, `bjs-review`, `bjs-performance-audit`, etc.): guias Babylon.js.
- `challenger-dev`: checklist específico deste jogo (dev server, screenshot, testes de carro/GLB, atmosfera).

## Regras de comunicação
- Responda em **português do Brasil**, direto e prático.
- Peça confirmação antes de ações destrutivas, mudanças de assets globais ou instalações de sistema; nunca peça senha no chat (use o diálogo oficial do sistema quando necessário, seguindo a skill `solicitacao-de-senha`).
- Prefira executar e verificar com ferramentas (shell, browse, screenshots, Blender) a apenas descrever o que fazer.
