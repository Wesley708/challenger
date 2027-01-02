# Contexto Completo do Projeto — 3D Studio & Racing Simulator

> **Nota**: Este é um projeto de fã, sem afiliação com montadoras. Nomes de marcas registradas foram removidos da documentação, da interface e dos textos internos; os veículos usam nomes genéricos.

> **Objetivo deste documento**: Servir como **contexto mestre (Ground Truth)** para qualquer desenvolvedor ou modelo de linguagem (LLM) que for dar continuidade, expandir, refatorar ou adicionar novos recursos a este simulador. Ele documenta arquitetura, stack técnico, física, renderização, áudio procedural/híbrido, mapa, inteligência artificial e a estrutura modular do projeto.

---

## 1. Visão Geral do Projeto

Este projeto é um simulador automotivo e estúdio mecânico 3D interativo executado no navegador (Web SPA). Ele combina modelagem de precisão, shaders PBR modernos, renderização com **Babylon.js 9** e motor de física **Havok (WebAssembly)**, com dirigibilidade calibrada no padrão "simcade" (inspirado na física acessível porém profunda de *Forza Horizon* e *Gran Turismo*).

### Garagem com 4 Veículos Operacionais:
1. **Muscle 1970 (Classic Racing)**: O muscle car clássico protagonista com motor V8 aspirado (malha GLB original + upgrades procedurais de lanternas traseiras e widebody).
2. **Hatch 2.0T**: Hatchback esportivo moderno com tração dianteira ágil (malha GLB + cockpit interior e assoalho estrutural procedurais).
3. **Buggy Off-Road V8**: Veículo off-road de chassi tubular 100% procedural no Babylon.js com suspensão exposta articulada, rodas cravudas, estepe e gaiola de proteção.
4. **Cupê Flat-6 Turbo 3.0**: Esportivo 100% procedural no Babylon.js com aerofólio clássico tipo cauda-de-baleia, paralamas abaulados, rodas estilo 5 raios e grade de ar tea-tray.

Além da exploração estética e mecânica (abertura de capô e portas, modo raio-x para ver motor V8, trem de força, diferencial e suspensão articulada), o jogo conta com um **circuito completo de corrida de ~3.7 km** com desfiladeiros, serra montanhosa, descida costeira e uma grande ponte em arco sobre o mar, disputado contra 4 oponentes controlados por IA com física própria, colisão com detritos e árvores, sistema de largada com pórtico semafórico e sistema de áudio dual-load com síntese procedural.

---

## 2. Stack Tecnológico & Ferramentas

| Camada | Tecnologia | Função Principal |
| :--- | :--- | :--- |
| **Framework UI** | React 19 (`react`, `react-dom`) | Interface modularizada de controle, HUD, radar de corrida, velocímetro e gerenciamento de estado |
| **Linguagem** | TypeScript 7+ (`strict: true`) | Tipagem estática rigorosa para física vetorial, shaders, HUD e nós de áudio |
| **Engine 3D** | Babylon.js 9 (`@babylonjs/core`, `@babylonjs/loaders`) | Renderizador WebGL/WebGPU, pipeline PBR, sombras dinâmicas, materiais customizados e meshes procedurais |
| **Motor de Física** | Havok Physics WASM (`@babylonjs/havok`) | Colisões de corpo rígido (OBB), física das zebras, impactos contra objetos do cenário |
| **Estilização** | Tailwind CSS v4 (`@tailwindcss/vite`) | Estilização reativa moderna, temas responsivos para desktop, tablets e smartphones |
| **Áudio Engine** | Web Audio API + AudioWorklet + Csound | Sistema dual-load (14 faixas on/off throttle), sintetizador DSP procedural em worklet e SFX espacial |
| **Modelagem 3D** | Blender CLI (`bpy` headless) & Procedural Babylon.js | Modelos híbridos (GLB exportados do Blender + carros e peças gerados programaticamente em código) |
| **Build & Dev** | Vite 8 + TypeScript | Hot dev server na porta 3000 e compilação otimizada para produção |

---

## 3. Estrutura Modular de Arquivos e Diretórios

Após a refatoração profissional de arquitetura, o código está dividido em domínios estritamente tipados e com responsabilidade única:

```
/
├── CONTEXTO_PROJETO.md                 # Este documento mestre de referência
├── metadata.json                       # Configurações do AI Studio (permissões, capacidades)
├── package.json                        # Dependências npm limpas e enxutas
├── tsconfig.json                       # Configuração TypeScript
├── vite.config.ts                      # Configuração do Vite + React + Tailwind
├── public/
│   ├── audio/                          # Arquivos WAV para áudio veicular e efeitos
│   │   ├── v8_on_840..5400.wav         # 7 loops de aceleração sob carga (throttle ON)
│   │   ├── v8_off_840..5400.wav        # 7 loops de freio-motor e desaceleração (throttle OFF)
│   │   ├── tire_screech.wav            # Canto de pneu modal stick-slip em borracha
│   │   ├── road_roll.wav               # Ruído de rolagem no asfalto dependente de velocidade
│   │   ├── wind_rush.wav               # Ruído aerodinâmico de vento em cabine (>40 km/h)
│   │   ├── gravel_curb.wav             # Brita/terra fora da pista e trepidação de zebra
│   │   ├── gear_shift.wav              # Clunk mecânico da alavanca de 4 marchas
│   │   ├── horn.wav                    # Buzina bitonal clássica (F4 + A4)
│   │   ├── exhaust_pop1..3.wav         # Estouros de escapamento (overrun backfire)
│   │   ├── upshift_bark.wav            # Ronco seco de corte de ignição na troca de marcha
│   │   ├── impact_heavy/pole/stake.wav # Colisões físicas com postes, barreiras e placas
│   │   ├── countdown_beep/go.wav       # Bips do pórtico de largada
│   │   ├── lap_chime/victory_chime.wav # Sininhos melódicos de volta e vitória
│   │   └── turn_blinker.wav            # Relé mecânico de setas/alerta
│   └── models/
│       ├── muscle_1970.glb           # Modelo 3D do Muscle 1970
│       └── hatch_turbo.glb            # Modelo 3D do Hatch 2.0T
├── tools/                              # Scripts offline e geradores Python / Csound
│   ├── build_muscle_1970.py            # Script Blender Python completo que gera o Muscle 1970 3D
│   ├── build_hatch_turbo.py            # Script Blender Python do Hatch 2.0T
│   ├── build_car_audio.py              # Script gerador de áudio Csound
│   └── csound/                         # Fontes de síntese acústica .csd
└── src/
    ├── App.tsx                         # Orquestrador React, teclado, loop principal e alternância de carros
    ├── index.css                       # CSS global com diretiva Tailwind
    ├── main.tsx                        # Ponto de entrada React
    ├── components/
    │   ├── DrivingControls.tsx         # Barrel de retrocompatibilidade para todos os controles e HUD
    │   ├── controls/                   # Módulos isolados de entrada do motorista
    │   │   ├── SteeringControls.tsx    # Volante virtual, setas, slider analógico e giroscópio
    │   │   └── PedalsAndShifter.tsx    # Pedais analógicos, câmbio em H e botões sequenciais
    │   ├── hud/                        # Módulos visuais da instrumentação de bordo
    │   │   ├── ArcTachometerHud.tsx    # Tacômetro esportivo com arco de LEDs e luz de troca
    │   │   ├── CarInstrumentCluster.tsx# Painel clássico analógico (velocímetro, RPM, pressão, óleo)
    │   │   ├── MiniMapRadar.tsx        # Radar circular com trilha da pista e oponentes
    │   │   └── RaceHud.tsx             # Cronômetro, posição na corrida, voltas e banners de largada/fim
    │   └── overlay/                    # Modais e barras superiores desacopladas
    │       ├── TopControlsBar.tsx      # Barra de ferramentas superior (hora do dia, câmeras, som, FPS, etc.)
    │       └── PauseModal.tsx          # Modal de pausa com opções de continuar, reiniciar e controles
    └── engine/
        ├── vehicles/                   # Modelos, controladoras e dinâmica dos 4 veículos
        │   ├── vehicleSpecs.ts         # Catálogo de especificações técnicas (Muscle 1970, Hatch 2.0T, Buggy Off-Road V8, Cupê Flat-6 Turbo)
        │   ├── carMechanics.ts         # Barrel central de re-exportação para retrocompatibilidade
        │   ├── carRig.ts               # Interface e estrutura de rig e nós visuais
        │   ├── carController.ts        # Controlador mestre de dinâmica, Havok e suspensão
        │   ├── challengerUpgrades.ts   # Upgrades procedurais de lanternas e kit widebody do Muscle 1970
        │   ├── bajaBuggyProcedural.ts  # Gerador 3D procedural do Buggy Off-Road V8
        │   └── porsche911Procedural.ts # Gerador 3D procedural do Cupê Flat-6 Turbo
        ├── world/                      # Pista, terreno, atmosfera e objetos
        │   ├── mapLayout.ts            # Spline Catmull-Rom do circuito (~3.7 km), waypoints e altimetria
        │   ├── dayNightSky.ts          # Controle de iluminação, sol, sombras e ciclo de horário
        │   ├── worldTextures.ts        # Geração de texturas procedurais (asfalto, zebras, faixas)
        │   ├── worldMeshUtils.ts       # Utilitários de extrusão e tesselação de malhas da pista
        │   ├── destructibleProps.ts    # Objetos destrutíveis (postes, placas de freio, barreiras)
        │   └── worldMap.ts             # Construtor do cenário completo (pontes, túneis, montanhas e mar)
        ├── effects/                    # Efeitos visuais e partículas de gameplay
        │   ├── collisionSparks.ts      # Faíscas dinâmicas em colisões e raspões
        │   ├── exhaustSmoke.ts         # Fumaça volumétrica de escape e queima de pneus
        │   ├── skidMarks.ts            # Marcas de frenagem e derrapagem contínuas no asfalto
        │   ├── speedLines.ts           # Linhas de velocidade cinéticas na visão de alta velocidade
        │   └── wheelMotionBlur.ts      # Desfoque de movimento nas rodas em rotação
        ├── audio/                      # Sistema de áudio veicular e efeitos sonoros
        │   ├── soundEngine.ts          # Gerenciador Web Audio API, crossfade de 14 faixas e SFX
        │   ├── engineSynthPresets.ts   # Presets acústicos sintetizados por modelo de motor
        │   └── engine-worklet.js       # Processador AudioWorklet para síntese DSP em tempo real
        ├── physics/                    # Raycasting e física auxiliar
        │   ├── arcadeRaycastVehicle.ts # Simulação de suspensão por raycast e contato de rodas
        │   └── handlingPresets.ts      # Presets de dirigibilidade (Normal, Sport, Drift, Muscle, Arcade)
        ├── race/                       # Sistema de corrida e inteligência artificial
        │   ├── npcRacers.ts            # IA dos 4 carros rivais com linha ideal e ultrapassagem
        │   └── npcPresets.ts           # Perfis e pinturas dos pilotos rivais (Vortex, Plum Fury, Venom, Cobalt)
        └── scene/                      # Orquestração do Babylon.js
            ├── studioScene.ts          # Inicialização da cena, loop de renderização e câmeras
            └── glowFilters.ts          # Oclusão e pós-processamento de brilho para lanternas e faróis
```

---

## 4. Arquitetura da Simulação & Física Veicular

Os veículos utilizam um modelo físico simcade refinado através do `carController.ts`:

1. **Chassis & Caixa de Colisão (Havok)**:
   - Um corpo dinâmico `PhysicsBody` com `PhysicsShapeBox` de dimensões autênticas para cada carro.
   - O loop de simulação opera em duas etapas sincronizadas:
     - `prePhysicsStep(dt, input, flags)`: Computa aceleração longitudinal, frenagem, atrito dos pneus, vetor de esterçamento, torque do motor e alimenta a velocidade linear e angular no Havok.
     - `postPhysicsSync(dt, input, flags)`: Lê do Havok o resultado de colisões contra o cenário e recalcula atitude da carroceria, deslocamento da suspensão e dados de telemetria.
2. **Direção Progressiva & Assistência de Contra-Esterço**:
   - Resposta adaptativa não linear `shapedSteer = sign * (0.48 * |s| + 0.52 * |s|²)`, fornecendo alta precisão em retas e autoridade instantânea em curvas travadas.
   - Sensibilidade adaptativa à velocidade (previne capotamentos e subesterço abrupto).
   - Detecção ativa de ângulo de deriva (`slipAngle`) com torque de auto-alinhamento e contra-esterço intuitivo para drifts controlados.
3. **Pneus, Atrito & Burnout**:
   - Curvas de transição suave com saturação de aderência baseadas em Pacejka simplificado.
   - Burnout ativado ao segurar freio + acelerador (>65% do curso) com o veículo quase parado, gerando fumaça densa e som agudo de borracha queimando.
   - Freio de mão com bloqueio das rodas traseiras para induzir sobresterço imediato em curvas fechadas (*hairpins*).
4. **Cinemática da Suspensão**:
   - Cálculo dinâmico de *dive* (afundamento da frente na frenagem), *squat* (afundamento traseiro em arrancadas fortes) e *body roll* (inclinação lateral por força centrífuga).

---

## 5. Sistema de Áudio Dual-Load & Síntese Híbrida

O motor de som `soundEngine.ts` opera de forma híbrida e adaptativa:

1. **Dual-Load Sample Crossfader**:
   - 14 arquivos WAV gravados/sintetizados em 7 degraus de rotação: `[840, 1400, 2100, 2900, 3700, 4500, 5400]` RPM.
   - Faixa `v8_on_*`: Camada sob aceleração e carga pesada (Wide Open Throttle).
   - Faixa `v8_off_*`: Camada sob alívio de acelerador, freio-motor e vácuo no coletor de admissão.
   - Interpolação suave em potência constante com base simultânea em RPM e na posição do pedal de acelerador (`throttle`).
2. **Síntese DSP Procedural via AudioWorklet**:
   - Um nó `engine-worklet.js` fornece harmônicos de combustão, pulsos de cilindros e ressonância de coletor em tempo real caso arquivos de som estejam carregando ou para complementar graves sub-bass pulsantes (32–110 Hz).
3. **Efeitos Dinâmicos e Espaciais**:
   - Estouros estocásticos de escapamento (*backfire / pops & bangs*) em desacelerações acima de 2.500 RPM.
   - Ronco seco de corte de ignição ao engatar nova marcha (*upshift bark*).
   - Efeitos contínuos de rolagem no asfalto (`road_roll.wav`), vento aerodinâmico (`wind_rush.wav`) e trepidação em brita/zebras (`gravel_curb.wav`).

---

## 6. Pista, Cenário e Destrutibilidade

1. **Traçado do Circuito (~3.7 km)**:
   - Modelado em `src/engine/world/mapLayout.ts` a partir de uma spline centripetal Catmull-Rom contínua.
   - Lookup Table (LUT) com 2400 amostras mapeia com precisão milimétrica a posição `(x, z)`, vetores tangentes e altimetria.
   - Setores diversificados: Reta dos Boxes, Subida do Desfiladeiro até o Mirante da Serra (+28m de cota), Descida Técnica Costeira e Travessia da Grande Ponte em Arco sobre o mar.
2. **Superfícies Dinâmicas**:
   - `dist <= 7.25m`: Asfalto liso de alta aderência (grip 1.0).
   - `7.25m < dist <= 8.45m`: Zebras (*curbs*) pintadas em vermelho e branco com vibração física e som tátil.
   - `dist > 8.45m`: Fora da pista (terra/cascalho) com perda progressiva de tração e levantamento de poeira.
3. **Props Físicos e Destrutíveis (`destructibleProps.ts`)**:
   - Centenas de postes de luz, placas de distância (150m, 100m, 50m), balizadores refletivos e chevrons de curva com quebra física em detritos dinâmicos via Havok.

---

## 7. Inteligência Artificial dos Oponentes (`npcRacers.ts`)

Grid de largada com 4 muscle cars rivais com personalidades "Drivatar":
- **Vortex #17** (Laranja): Pilotagem agressiva (`aggression: 0.95`), freia tarde e ataca por dentro.
- **Plum Fury #44** (Roxo): Alta consistência (`consistency: 0.97`), defende a linha interna e prioriza saídas de curva.
- **Venom #08** (Verde): Equilibrado e defensivo, protege a posição sob aproximação.
- **Cobalt #23** (Azul Metálico): Ritmo constante com variações orgânicas de linha e pequenas reações a pressão direta.

Mecanismos integrados de *Pace Scaling* dinâmico para disputas emparelhadas e sistema anti-travamento com ré automática (`reverseTimer`) caso colidam com barreiras.

---

## 8. Pipeline Visual & Iluminação Low Poly Sunset

- **ACES Tone Mapping**: Ativado nativamente via Babylon.js com exposição balanceada (`exposure = 1.12`).
- **Névoa de Vale Exponencial**: Gradiente suave dourado (`#e89b6b`, densidade `0.0014`) com anéis concêntricos de névoa atmosférica nos vales.
- **Iluminação Solar & Sombras**: Luz direcional de pôr do sol (`#ffaa55`) com frustum ortográfico dinâmico centrado no carro e sem artefatos de *shadow acne*.
- **SkyDome Estável**: Gradiente vertical infinito (`infiniteDistance = true`, `parent = null`) que acompanha a câmera por todo o trajeto de 3.7 km.
- **GlowLayer com Oclusão de Profundidade**: Máscara de emissão para lanternas traseiras e faróis sem vazamento de luz através da lataria ou de pontes.
- **Marcas de Pneu Persistentes (*Skidmarks*)**: Fitas translúcidas dinâmicas sobre o asfalto com desvanecimento suave.

---

## 8.1 Sistema de Qualidade Gráfica, Resolução Dinâmica e Acessibilidade

- **Presets (`src/engine/scene/graphicsQuality.ts`)**: `auto` (detecta o aparelho: GL de software → Desempenho; mobile → Equilibrado; 8+ núcleos → Alto), `performance`, `balanced`, `high`, `ultra`. Cada preset define `scaleMultiplier` (escala base de resolução), piso de DRS, sombras (ligadas, `shadowRefreshRate`, `shadowMapSize` 512/1024/1536/2048), glow, FXAA, bloom, nitidez, aberração cromática, grão de filme, vinheta e color grading (exposição/contraste/saturação via `ColorCurves`).
- **Aplicação em runtime (`ChallengerStudioScene.setGraphicsQuality`)**: troca sem recarregar; `applyGraphicsQuality()` reconfigura escala de hardware, `ImageProcessingConfiguration`, GlowLayer, sombras (`keyLight.shadowEnabled` + `markAllMaterialsAsDirty`) e `DefaultRenderingPipeline` (prepare manual).
- **DRS (resolução dinâmica)**: degraus `[1.0, 0.92, 0.84, 0.76, 0.68, 0.6]` limitados ao piso do preset. Ao atingir o piso e continuar abaixo de 60 FPS, sacrifica efeitos na ordem bloom → refresh de sombras (2 frames) → glow → sombras, restaurando na ordem inversa quando o FPS estabiliza.
- **Detecção de mobile**: apenas UA móvel ou ponteiro `coarse` com viewport curta; janelas estreitas de desktop não perdem mais glow/FXAA/sombras.
- **UI**: botão de gráficos na barra superior (popover "Qualidade Gráfica") e grade AUTO/FPS/EQ/ALTO/ULTRA no modal de pausa. Persistência em `localStorage["challenger_graphics_quality_v1"]`. Tecla **G** cicla os presets; tecla **U** (ou botão "Recuperar na Pista") teleporta o carro para o ponto mais próximo do centro da pista via `controller.resetPosition(x, z, yaw)` sem reiniciar a corrida.
- **Diagnóstico**: hook `window.__challenger.getStats()` retorna FPS, qualidade resolvida, razão de DRS, escala de hardware, resolução de render, malhas ativas e flags de sombras/glow/bloom.
- **Áudio master**: cadeia `masterCompressor → highpass 28 Hz → lowshelf 110 Hz (+2,6 dB) → peaking 2,8 kHz (+2 dB) → highshelf 9 kHz (+2,4 dB) → makeup 1,22× → limiter (-2 dB, ratio 16)` antes do controle de volume.

---

## 8.2 Mundo, Texturas, Clima, Câmera e Efeitos (pacote visual/gameplay)

- **Chão/grama (`world/worldMap.ts`)**: perfil de corredor `terrainProfileAt(x,z)` compartilhado entre vértices do terreno e posicionamento de props — dentro do corredor (≤10,53 m do eixo) o terreno fica 0,24 m abaixo do asfalto, no verge (10,53..13,93 m) acompanha a rampa da faixa de grama −0,14 m, e de 13,93 a 27,93 m vira talude suave até o relevo natural (`terrainBedHeightAt`). Isso garante que a malha grosseira (220×220) nunca fure a pista. Terreno com **textura procedural de grama** (`createGrassTerrainTexture`, mosaico low-poly 24 células + manchas + grão) e **5.275 tufos thin-instanced** (verge 2.400, talude 2.000, campos 1.200 + grade do pit).
- **Ciclo dia/noite (`world/dayNightSky.ts`)**: 19 keyframes autorais interpolados por Hermite cúbico monótono (PCHIP) cíclico; sky dome é um `ShaderMaterial` direcional (4 bandas verticais, scattering solar, belt of Venus/sombra da Terra, halo lunar, faixa da Via Láctea, dither); 1.120 estrelas, 3 decks de nuvens altos; `createSunsetEnvironmentCube(scene, isLowRes, hour)` deriva o cubemap PBR do estado horário e `studioScene.refreshEnvironmentCubeIfNeeded()` regenera quando o horário anda ≥0,75 h.
- **Texturas (`world/worldTextures.ts`)**: todas procedurais em canvas síncrono (PRNG mulberry32, sem assets async): asfalto 512/1024 com agregado/desgaste/remendo, praça 512×1536 com BOX 01–04, xadrez/chevrons 2×, placas 1024×320 (diner, mirante, setores), patrocinadores 2048×256, muro de boxes, banner, água 1024², folha de palmeira 256×1024, casca 512² (albedo+bump), skid 512², placas de distância.
- **Câmera/sensação de velocidade (`studioScene.updateCamera`, `effects/speedLines.ts`, `effects/wheelMotionBlur.ts`)**: chase mais próximo/baixo e ancorado (dist 4,75 m, alt 1,68 m), FOV dinâmico 0,82→1,24 rad (+0,095 nitro, teto 1,34), roll de curva, micro-shake aero >130 km/h, rumble em zebra/fora de pista, kick de troca de marcha; hood com FOV de velocidade + vibração. Speed lines 56 streaks a partir de ~98 km/h; wheel blur a partir de ~68 km/h usando `ctrl.wheelVisualOmega`.
- **Vento (áudio, `soundEngine.update`)**: `windNorm = (speedKmh-60)/(maxKmh-60)^1.85`, volume base 0,62 (teto 0,56, interior ×0,72), buffeting lento por senoides (3,1/5,7 Hz), filtros proporcionais ao vento; `roadVol` 0,24 pow 0,68.
- **Pneus/dirigibilidade (`vehicles/carController.ts`, `physics/arcadeRaycastVehicle.ts`, `handlingPresets.ts`, `vehicleSpecs.ts`)**: rotação visual = speed/raio com lock no handbrake/freada (ABS ~10 Hz) e patinação na largada; rodas dianteiras seguem a inclinação local do terreno; transferência de peso ampliada (pitch ±0,07, roll ±0,085 rad); fumaça/skidmarks nas pegadas por eixo com intensidade ∝ slip; tuning padrão/sport mais aderente (grip lateral 1,35, brakeForce 1,15, steer 1,0, stability 1,3) preservando drift e o shape do tuning; ABS progressivo; chiado ∝ slip real.
- **Fogo do escapamento (`effects/exhaustFlames.ts`, novo)**: thin instances aditivas em 1 draw call com shader procedural em camadas (base azulada/núcleo quente/cauda laranja-vermelha ou nitro azul-branco), flicker, brasas, e 2 `PointLight` em pool (`exhaustFlameLightA/B`, range 7,2 m, sem sombra, laranja↔azul). Dispara por `heatBurst` (backfire/lift/upshift/downshift/limitador) e nitro. Os pontos de emissão são `spec.exhaustTips` em coordenadas **BodyShell-locais** (centro da boca de cada ponteira: Muscle 1970 e Hatch 2.0T quad-tip com 4 pontos; Buggy Off-Road V8/Cupê Flat-6 Turbo 2 pontos) — smoke e flames transformam via `bodyShell`, nunca via root. Intensidade reduzida ~40–50% após feedback ("muito forte"). `maxSimultaneousLights` de roadMat/terrainMat/gravelMat/vergeMat/plazaMat/concreteMat = 6.
- **Ponte/placas**: quads de gravel/verge omitidos no corredor da ponte; `dinerSignBack`/`miranteSignBack` (twins rotacionados 180°) para o texto não ficar espelhado.

---

## 9. Guia de Continuidade para Desenvolvedores e LLMs

Ao dar manutenção ou estender este projeto:

1. **Verificação de Compilação Obrigatória**:
   - Sempre execute `compile_applet` e `lint_applet` (ou `npx tsc --noEmit`) antes de finalizar qualquer intervenção.
2. **Respeite a Separação de Responsabilidades**:
   - Veículos e física: `src/engine/vehicles/` (specs, controller, procedural cars).
   - Pista e cenário: `src/engine/world/` (layout, texturas, meshes, props).
   - Efeitos visuais: `src/engine/effects/` (fumaça, faíscas, skidmarks).
   - Áudio: `src/engine/audio/` (sound engine, presets, worklet).
   - Interface do usuário: `src/components/controls/`, `src/components/hud/` e `src/components/overlay/`.
   - Scripts offline e geradores: `tools/`.
3. **Barrels de Retrocompatibilidade**:
   - `src/components/DrivingControls.tsx` e `src/engine/vehicles/carMechanics.ts` atuam como barrels para garantir que nenhum import legado quebre. Mantenha os re-exports sincronizados se adicionar novos componentes ou tipos públicos.
4. **Preservação de Performance**:
   - Evite alocações de vetores dentro do loop de renderização (`renderLoop` / `prePhysicsStep`). Reutilize instâncias estáticas ou pools de vetores para manter 60 FPS contínuos em qualquer dispositivo.

