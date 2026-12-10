# Contexto Completo do Projeto — 1970 Dodge Challenger R/T: 3D Studio & Racing Simulator

> **Objetivo deste documento**: Servir como **contexto mestre (Ground Truth)** para qualquer desenvolvedor ou modelo de linguagem (LLM) que for dar continuidade, expandir, refatorar ou adicionar novos recursos a este simulador. Ele documenta arquitetura, stack técnico, física, renderização, áudio procedural, mapa, inteligência artificial e um relatório completo com oportunidades de melhoria.

---

## 1. Visão Geral do Projeto

Este projeto é um simulador automotivo e estúdio mecânico 3D interativo executado no navegador (Web SPA). O veículo protagonista é um clássico **1970 Dodge Challenger R/T 426 Hemi**, modelado em proporções autênticas através da CLI do Blender e renderizado com **Babylon.js** e motor de física **Havok (WebAssembly)**, com design de dirigibilidade refinado no padrão "simcade" (inspirado na física acessível porém profunda de *Forza Horizon* e *Gran Turismo*).

Além da exploração estética e mecânica (abertura de capô e portas, modo raio-x para ver motor V8, trem de força, diferencial e suspensão de braço duplo articulada), o jogo conta com um **circuito completo de corrida de ~3.7 km** com desfiladeiros, serra montanhosa, descida costeira e uma grande ponte em arco sobre o mar, disputado contra 4 oponentes controlados por IA com física própria, colisão com detritos e árvores, sistema de largada com pórtico semafórico e sistema de áudio integralmente sintetizado via **Csound CLI**.

---

## 2. Stack Tecnológico & Ferramentas

| Camada | Tecnologia | Função Principal |
| :--- | :--- | :--- |
| **Framework UI** | React 19 (`react`, `react-dom`) | Interface de controle, HUD, radar de corrida, velocímetro e gerenciamento de estado |
| **Linguagem** | TypeScript 7+ (`strict: true`) | Tipagem estática rigorosa para física vetorial, shaders e nós de áudio |
| **Engine 3D** | Babylon.js 9 (`@babylonjs/core`, `@babylonjs/loaders`) | Renderizador WebGL/WebGPU, pipeline PBR, sombras dinâmicas, materiais customizados |
| **Motor de Física** | Havok Physics WASM (`@babylonjs/havok`) | Colisões de corpo rígido (OBB), física das zebras, impactos contra objetos do cenário |
| **Estilização** | Tailwind CSS v4 (`@tailwindcss/vite`) | Estilização reativa, temas responsivos para desktop, tablets e smartphones |
| **Áudio Engine** | Web Audio API + Csound CLI (`csound 6.18`) | Síntese acústica física de motores V8 Hemi, waveguides de escape e SFX procedural |
| **Modelagem 3D** | Blender CLI (`bpy` / Blender 3.x/4.x em modo headless) | Scripts Python que geram o modelo `.blend` e exportam `.glb` do veículo e adereços |
| **Build & Dev** | Vite 8 + Node.js (Express server opcional) | Hot dev server na porta 3000 e compilação otimizada para produção |

---

## 3. Estrutura de Arquivos e Diretórios

```
/
├── CONTEXTO_PROJETO.md                 # Este documento de referência global
├── metadata.json                       # Configurações do AI Studio (permissões, capacidades)
├── package.json                        # Dependências npm
├── tsconfig.json                       # Configuração TypeScript
├── vite.config.ts                      # Configuração do Vite + React + Tailwind
├── public/
│   ├── audio/                          # 26 arquivos WAV estéreo/mono sintetizados via Csound
│   │   ├── v8_idle.wav                 # Loop V8 840 RPM (marcha lenta fase-bloqueada)
│   │   ├── v8_1380.wav, v8_2040.wav    # Loops intermediários de torque
│   │   ├── v8_2880.wav, v8_3960.wav    # Loops de média-alta rotação
│   │   ├── v8_5400.wav                 # Loop de potência máxima no corte
│   │   ├── v8_decel.wav                # Loop de freio-motor e vácuo em desaceleração
│   │   ├── exhaust_pop1..3.wav         # Estouros de escapamento aleatórios (overrun backfire)
│   │   ├── upshift_bark.wav            # Ronco seco de corte de ignição na troca de marcha
│   │   ├── engine_start.wav            # Motor de arranque + ignição do V8
│   │   ├── tire_screech.wav            # Canto de pneu modal stick-slip em borracha
│   │   ├── road_roll.wav               # Ruído de rolagem no asfalto dependente de velocidade
│   │   ├── wind_rush.wav               # Ruído aerodinâmico de vento em cabine (>40 km/h)
│   │   ├── gravel_curb.wav             # Brita/terra fora da pista e trepidação de zebra
│   │   ├── gear_shift.wav              # Clunk mecânico da alavanca Hurst de 4 marchas
│   │   ├── horn.wav                    # Buzina bitonal clássica Chrysler (F4 + A4)
│   │   ├── impact_heavy/pole/stake.wav # Colisões físicas com postes, barreiras e placas
│   │   ├── countdown_beep/go.wav       # Bips do pórtico de largada
│   │   ├── lap_chime/victory_chime.wav # Sininhos melódicos de volta e vitória
│   │   └── turn_blinker.wav            # Relé mecânico de setas/alerta
│   └── models/
│       ├── challenger_rt.glb           # Modelo 3D exportado do Dodge Challenger R/T 1970
│       └── challenger_rt.blend         # Arquivo fonte do Blender
├── scripts/
│   ├── build_car_audio.py              # Script orquestrador que executa Csound CLI e normaliza áudio
│   ├── build_challenger.py             # Script Blender Python completo que gera o Challenger 3D
│   ├── csound/                         # Arquivos .csd gerados durante o processo de síntese
│   ├── generate_start_gantry.py        # Script Blender para pórtico de largada com displays
│   ├── generate_curbs.py               # Gerador de zebras de curva
│   ├── generate_guardrail.py           # Guardrails metálicos W-beam
│   └── generate_trees.py               # Árvores e vegetação procedural
└── src/
    ├── App.tsx                         # Componente mestre React, atalhos de teclado, HUD e câmeras
    ├── index.css                       # CSS global com diretiva Tailwind
    ├── main.tsx                        # Ponto de entrada React
    ├── components/
    │   └── DrivingControls.tsx         # HUD, volantes, sliders de direção, acelerador/freio, radar
    └── engine/
        ├── carMechanics.ts             # Controlador físico, Ackermann, suspensão, Havok RigidBody
        ├── destructibleProps.ts        # Objetos do cenário destrutíveis (postes, placas, cones)
        ├── exhaustSmoke.ts             # Sistema de partículas volumétricas de escape e fumaça de pneu
        ├── mapLayout.ts                # Spline Catmull-Rom do circuito, waypoints e altimetria
        ├── npcRacers.ts                # IA dos 4 carros rivais, linhas de corrida e ultrapassagem
        ├── soundEngine.ts              # WebAudio Engine: crossfader de 6 faixas, filtros, saturação
        ├── studioScene.ts              # Cena principal Babylon.js, loop de animação e eventos
        └── worldMap.ts                 # Construção do mundo 3D: asfalto, pontes, mar, montanhas
```

---

## 4. Arquitetura da Simulação & Física Veicular

O veículo é gerenciado pela classe `ChallengerMechanicsController` em `src/engine/carMechanics.ts`:

1. **Chassis & Caixa de Colisão (Havok)**:
   - Um corpo dinâmico `PhysicsBody` com `PhysicsShapeBox` de dimensões autênticas (largura: 2.08m, altura: 1.15m, comprimento: 4.84m) representa o veículo no espaço tridimensional.
   - O loop de simulação opera em duas etapas sincronizadas para evitar instabilidade:
     - `prePhysicsStep(dt, input, flags)`: Computa aceleração longitudinal, frenagem, atrito dos pneus, vetor de esterçamento, torque do motor e alimenta a velocidade linear e angular no Havok.
     - `postPhysicsSync(dt, input, flags)`: Lê do Havok o resultado de colisões contra o cenário e recalcula atitude da carroceria, deslocamento da suspensão e dados de telemetria.
2. **Direção Progressiva & Assistência de Contra-Esterço (Forza Horizon Style)**:
   - Resposta não linear `shapedSteer = sign * (0.48 * |s| + 0.52 * |s|²)`, fornecendo alta precisão em retas e autoridade instantânea em curvas travadas.
   - Sensibilidade adaptativa à velocidade (quanto mais rápido o carro, menor o ângulo máximo de esterço para prevenir capotamentos e subesterço abrupto).
   - Detecção ativa de ângulo de deriva (`slipAngle`): quando o jogador esterça no sentido oposto à derrapagem (contra-esterço / drift), o sistema aumenta a autoridade da direção para permitir drifts controlados.
3. **Pneus & Modelo de Atrito**:
   - Atrito longitudinal e lateral baseado em curvas de transição suave com saturação de aderência.
   - Burnout ativado ao segurar freio + acelerador (>65% do curso) com o veículo quase parado, gerando fumaça densa e som agudo de borracha queimando.
   - Freio de mão bloqueia as rodas traseiras, induzindo sobresterço imediato para entrada rápida em grampos (*hairpins*).
4. **Cinemática da Suspensão Double-Wishbone**:
   - Braços triangulares dianteiros e eixo traseiro rígido com feixe de molas articulados individualmente.
   - Cálculo de *dive* (afundamento da frente na frenagem), *squat* (afundamento traseiro em arrancadas fortes) e *body roll* (inclinação lateral por força centrífuga).
   - O capô e as duas portas possuem eixos de rotação (*hinge pivots*) animados suavemente via `damp()`.

---

## 5. Sistema de Áudio Acústico com Csound

Em vez de sintetizadores por osciladores comuns de WebAudio (que soam artificiais), todo o áudio foi criado e pré-renderizado pelo compilador de áudio **Csound 6.18**:

1. **Modelo Acústico do V8 Hemi (V8_CSD)**:
   - Utiliza um *opcode* customizado de pulso de escape bifásico (`HemiBlowdownPulse`): uma onda positiva de sopro de combustão com descompressão exponencial seguida por uma onda de rarefação refletida pelo coletor do cabeçote.
   - Ordem de ignição autêntica do motor Chrysler Hemi: `1-8-4-3-6-5-7-2` em ciclo de 720 graus do virabrequim, distribuída entre dois bancos de cilindros (esquerdo e direito) com linhas de atraso (*waveguide delays*) simulando o tubo primário de escape de aço.
   - Turbulência estocástica ciclo-a-ciclo por cilindro gerada com ruído interpolado (`randi`), simulando a instabilidade física de um comando de válvulas bravo de corrida.
   - Filtragem passa-baixa e equalização paramétrica de baixo fator Q com ressonância de peito no escapamento sem frequências estridentes.
2. **Camadas em Tempo Real no Navegador (`V8SoundEngine`)**:
   - **Crossfade de Potência Constante em 6 Faixas**: `[840, 1380, 2040, 2880, 3960, 5400]` RPM. A transição entre os arquivos é ponderada por `cos(t)` e `sin(t)` para manter o volume RMS contínuo.
   - **Saturação Dinâmica**: Um nó `WaveShaperNode` com curva hiperbólica `tanh` aumenta a agressividade do som quando a borboleta do acelerador está 100% aberta (*WOT - Wide Open Throttle*).
   - **Camada de Freio-Motor (`v8_decel.wav`)**: Entra em ação quando o acelerador é solto em rotações elevadas, simulando a aspiração sob vácuo e compressão no freio-motor.
   - **Estouros de Escape Aleatórios (`exhaust_pop1..3.wav`)**: Disparados estocasticamente em desacelerações bruscas ou reduções de marcha acima de 2500 RPM.
   - **Som de Troca de Marcha (`upshift_bark.wav`)**: Estalo de corte momentâneo de ignição ao subir marcha sob forte carga.
   - **Sons de Ambiente Contínuos**:
     - `road_roll.wav`: Rolagem dasfalto proporcional à velocidade linear.
     - `wind_rush.wav`: Vento aerodinâmico na carroceria acima de 40 km/h.
     - `gravel_curb.wav`: Ativado dinamicamente pela telemetria quando o carro pisa em zebras ou sai para a grama/terra.

---

## 6. Pista, Cenário e Destrutibilidade

1. **Traçado do Circuito (~3.7 km)**:
   - Modelado em `src/engine/mapLayout.ts` a partir de uma lista de pontos de controle interpolados por spline centripetal Catmull-Rom.
   - Tabela de busca (*Lookup Table - LUT*) com 2400 amostras calcula comprimento exato e mapeia coordenadas `(x, z)` para progresso normalizado `[0.0 .. 1.0]` e vice-versa.
   - Altimetria natural: reta dos boxes no nível zero, subida íngreme pelo desfiladeiro norte até o Mirante da Serra (+28m de cota), descida em declive com vista para a baía oceânica e travessia da Grande Ponte em Arco.
2. **Detecção de Superfície em Tempo Real**:
   - A distância radial ao eixo da pista é calculada a cada quadro:
     - `dist <= 7.25m`: Asfalto liso de alta aderência (grip 1.0).
     - `7.25m < dist <= 8.45m`: Zebras (*curbs*) pintadas em vermelho e branco; adiciona trepidação vertical na suspensão e som rítmico de impacto.
     - `dist > 8.45m`: Fora da pista (terra/cascalho); reduz aderência em até 30%, aumenta arrasto de rolagem e levanta poeira.
3. **Props Físicos e Destrutíveis (`destructibleProps.ts`)**:
   - Ao longo do circuito existem centenas de postes de iluminação pública, bandeiras de patrocinador, placas de distância (150m, 100m, 50m), balizadores refletivos e placas de sinalização de curva (chevrons).
   - Ao colidir em alta velocidade, o objeto se quebra em pedaços de entulho (*debris*) que recebem impulso cinético, gravidade e rotação angular via Havok, reproduzindo som de impacto metálico ou de fibra.

---

### 7. Inteligência Artificial dos Oponentes (`npcRacers.ts`)

O grid de largada conta com 4 muscle cars rivais com pinturas e comportamentos distintos baseados em personalidades estilo "Drivatar" e imperfeições humanas:
- **Vortex #17** (Laranja): Pilotagem agressiva (`aggression: 0.95`, `brakingBias: 1.05`), busca tangências tardias, freia mais tarde e mergulha por dentro.
- **Plum Fury #44** (Roxo Plum Crazy): Altamente consistente (`consistency: 0.97`, `brakingBias: 0.96`), prioriza velocidade de saída de curva e defesa de linha interna.
- **Venom #08** (Verde Sublime): Equilibrado e defensivo (`defensiveness: 0.85`), fecha levemente a linha interna quando o jogador está a menos de 14m.
- **Cobalt #23** (Azul Metálico): Ritmo constante com micro-oscilações de baixa frequência no `laneOffset` e chance sutil de erro de frenagem sob pressão direta.

### Mecanismos de Ritmo e Recuperação:
- **Pace Scaling Dinâmico**: O ajuste de ritmo (`paceMult`) e `cornerSkill` escala suavemente conforme a diferença de progresso na pista (`progDiff`), atacando mais forte nas curvas quando atrás (`progDiff > 0.02`) e aliviando o ritmo levemente quando o jogador fica para trás (`progDiff < -0.08`).
- **Recuperação de Travamento (`reverseTimer`)**: Detecção de sentido de bloqueio, esterço corretivo em direção ao centro da pista (`currWp.x, currWp.z`) durante a ré (0.85s) e controle de throttle (0.65 nos primeiros 0.6s) para evitar patinagem e novos impactos.

---

## 8. Pipeline Visual & Direção de Arte Pôr do Sol Low Poly

O simulador adota uma estética estilizada **Low Poly Sunset** inspirada em clássicos *arcade* e arte vetorial 3D moderna, configurada nativamente no Babylon.js sem alterar a física veicular nem a HUD:

1. **Tone Mapping & Exposição ACES**:
   - `scene.imageProcessingConfiguration.toneMappingEnabled = true`
   - `scene.imageProcessingConfiguration.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES`
   - `scene.imageProcessingConfiguration.exposure = 1.12`
2. **Neblina Exponencial Sutil (Horizonte Dourado) & Anéis Atmosféricos de Vale**:
   - `scene.fogMode = BABYLON.Scene.FOGMODE_EXP2`
   - `scene.fogColor = BABYLON.Color3.FromHexString('#e89b6b')`
   - `scene.fogDensity = 0.0014` (densidade suave calibrada para manter legíveis as cordilheiras e nuvens no horizonte).
   - Anéis concêntricos de névoa de vale (`valleyHazeNear` e `valleyHazeFar`) com altura calibrada (76m e 100m) aninhados na base das cordilheiras.
3. **Iluminação Direcional de Pôr do Sol & Sombras Sem Acne**:
   - **DirectionalLight (`sunLight`)**: Cor `#ffaa55`, `intensity = 2.6`, vetor direcional `(-0.65, -0.26, 0.71).normalize()`.
   - **Frustum Ortográfico com Tracking em Tempo Real**: `orthoLeft = -42, orthoRight = 42, orthoTop = 42, orthoBottom = -42`, `shadowMinZ = 25`, `shadowMaxZ = 155`, `bias = 0.0016`, `normalBias = 0.075`.
   - **Prevenção de Shadow Acne**: Os veículos (`player` e NPCs) projetam sombras nítidas no asfalto mas possuem `receiveShadows = false` em suas próprias peças móveis e na mureta interna dos boxes, eliminando listras pretas triangulares de auto-sombreamento.
   - **HemisphereLight (`hemiLight`)**: Difusa `#8c6bb1` (céu arroxeado) e solo `#3a2d45` (sombras arroxeadas quentes), `intensity = 0.95`.
4. **Céu Gradiente Low Poly (SkyDome Estável)**:
   - Esfera `CreateSphere('skyDome', { diameter: 800, segments: 16 })` com textura dinâmica vertical 256px:
     - Topo (0.0 a 0.38): Roxo escuro `#2b1d42`
     - Meio (0.445): Coral `#d96b43`
     - Horizonte (0.50): Dourado quente `#ffbe76`
     - Base abaixo do horizonte (0.58 a 1.0): Névoa dourada `#e89b6b`
   - `fogEnabled = false`, `disableLighting = true`, `disableDepthWrite = true`, `infiniteDistance = true` e **`parent = null`** (requisito do Babylon.js para que `infiniteDistance` acompanhe dinamicamente a matriz da câmera em todo o trajeto de 3.7 km sem distorcer o gradiente).
5. **Nuvens Volumétricas Low Poly Geométricas**:
   - 6 nuvens volumétricas low poly espalhadas mais alto no céu (cada uma feita com 3 a 4 `CreateIcoSphere` de `subdivisions: 1`, `convertToFlatShadedMesh()`, cor pêssego-claro `#ffd6b3`, transparência equilibrada, `fogEnabled = false`, `infiniteDistance = true` e `parent = null`).
6. **Fumaça de Escapamento Low Poly & Faíscas**:
   - Pequenas esferas facetadas `CreateIcoSphere` (`subdivisions: 1`, `convertToFlatShadedMesh()`) cor branca/cinza-clara (`#e8eaed`), emitidas simultaneamente pelos dois escapamentos e pelos pneus traseiros em derrapagem. Faíscas direcionais em impactos contra muretas.
7. **Sombra de Contato no Chão (Blob Shadow & Directional Shadows)**:
   - Plano horizontal fino (`y = 0.02`) com textura radial preta transparente nas bordas anexado abaixo do chassi do jogador e de todos os rivais, complementado por sombras diagonais projetadas pela luz direcional na pista e muretas.
8. **Gramado Low Poly Unificado e Vegetação**:
   - Todo o terreno (`terrainMesh`), as faixas de brita (`gravelMesh`) e bordas externas (`vergeMesh`) compartilham o mesmo tom verde-oliva low poly (`#3f6329`, roughness `0.95`, flat shaded).
   - A junção entre o asfalto e as faixas laterais é contínua e sem frestas; os tufos de matinhos (`grass_tuft.glb`) foram reduzidos em escala (40% do tamanho inicial) para proporcionalidade harmoniosa com a pista.
9. **Cordilheiras Alpinas Low Poly e Limpeza de Relevo Próximo**:
   - Substituição total do modelo `mountain_range.glb` por 4 variantes procedurais de cordilheiras alpinas facetadas (`mountainVariants`), com cristas assimétricas, selas suaves, esporões laterais e topos com neve em degradê angular pelas faces.
   - A altura das 3 camadas de montanhas ao fundo foi reduzida em 30% para equilibrar o horizonte com o céu e as nuvens.
   - Remoção completa de montanhas e morros isolados próximos à pista (`canyon_mesa.glb`), deixando o vale limpo e a visão desobstruída.
10. **GlowLayer com Oclusão de Profundidade & Faróis Suaves**:
    - O `GlowLayer` do Babylon.js utiliza `customEmissiveColorSelector` retornando `(0, 0, 0, 1)` para malhas opacas do cenário e dos carros, agindo como oclusores de profundidade reais. Isso impede que lanternas traseiras ou faróis vazem através da lataria ou de pontes distantes.
    - O facho de luz no chão (`headlightBeam`) usa projeções radiais elípticas com penas graduais nas bordas (`Engine.ALPHA_ADD`, alpha 0.16), sem polígonos triangulares duros sobre o asfalto.
11. **Vidros e Transparência dos Carros**:
    - Material PBR para os vidros (`Mat_Car_Glass`) com opacidade calibrada em `alpha = 0.49` (+15% no total) e reflexibilidade ampliada (`environmentIntensity = 2.05`, `specularIntensity = 2.30`, `metallic = 0.13`, roughness ultra-fina `0.022` com clear coat), gerando reflexos vívidos e espelhados do céu dourado e das montanhas sem bloquear a visão do interior/volante.
12. **Pórticos, Cronômetros e Semáforo de Largada**:
    - Texturas dinâmicas configuradas com `tex.update(false)` para manter painéis, cronômetros e letreiros em pé e perfeitamente legíveis (sem inversão vertical).
    - Remoção dos mostradores estáticos parados (`00 00:0 00`) e seus suportes dos pórticos dos setores intermediários, mantendo as placas informativas funcionais do circuito e apenas o cronômetro vivo na largada.
    - Barra inferior de luzes de largada com 5 pods automotivos: proteções abertas (`Mesh.NO_CAP`), acendimento sequencial da esquerda para a direita e iluminação pontual limpa sem borrões centrais.

---

## 9. Relatório da Volta na Pista & Diagnóstico do Jogo

Após realizar uma volta completa de testes por todos os setores do circuito (da largada até a bandeirada final), reunimos uma avaliação detalhada de pontos fortes, pontos fracos e oportunidades de evolução:

### 9.1. Análise Setor por Setor

1. **Reta dos Boxes e Curva 1 (Sul para Norte)**:
   - *Comportamento*: Aceleração forte de 1ª a 4ª marcha. O motor responde com excelente peso acústico e a fumaça de esferas low poly dá ótima sensação de propulsão e estilo visual nítido.
   - *Observação*: A frenagem para a Curva 1 está equilibrada, com contraste nítido entre o asfalto cinza-chumbo e as zebras vermelho e branco.
2. **Subida do Desfiladeiro e Mirante da Serra (Noroeste / Cota +28m)**:
   - *Comportamento*: A transferência de peso nas curvas em "S" em subida transmite bem a inércia dos quase 1.700 kg do Challenger (ou agilidade do i30 N). O céu permanece absolutamente estável no horizonte sem qualquer deslocamento ou corte.
   - *Observação*: As zebras internas são muito divertidas de atacar; o som de impacto das zebras e a resposta da suspensão tornam a pilotagem envolvente.
3. **Descida Técnica Costeira (Nordeste para Sudeste)**:
   - *Comportamento*: Ao reduzir de 3ª para 2ª marcha com o acelerador solto, os estouros de escapamento (*backfire*) e o ronco de freio-motor funcionam perfeitamente.
   - *Observação*: O gramado lateral verde-oliva com pedras low poly enriquece a composição da paisagem contra as muretas de concreto quentes.
4. **Grande Ponte em Arco e Retorno aos Boxes**:
   - *Comportamento*: Visualmente impressionante com o mar e o reflexo solar na água sob o pôr do sol dourado. A velocidade chega a passar de 210 km/h na 4ª marcha.
   - *Observação*: A iluminação de pôr do sol cria sombras projetadas compridas e contrastadas que acompanham o veículo em tempo real.

---

## 10. Relatório de Implementações Realizadas (Fases 1, 2 e 5)

As seguintes melhorias do backlog de 20 tarefas foram implementadas, testadas e validadas com sucesso:
1. **Física de Pista e Estabilidade**: Eliminação do "grude" em zebras, grama e muretas (`surfaceRollDrag` otimizado, preservação de velocidade tangencial em raspões de guard-rail <32°), e suavização da recuperação de drift e contra-esterço sem snap-oversteer.
2. **Mecânica de NITRO**: Barra HUD conectada à física, carregada continuamente durante drifts, vácuo e altas velocidades (>140 km/h), ativada por duplo toque no acelerador ou Shift (>0.15 carga) com +20% de aceleração, +10% de velocidade máxima e zoom de FOV.
3. **Câmera Chase Cinematográfica**: Atraso angular amortecido (`cameraYawLag`), deslocamento lateral de drift, inclinação por esterço e micro-vibração vertical ao passar por zebras ou atingir o corte de giro.
4. **Fumaça Realista de Pneus**: Substituição de esferas poligonais por partículas volumétricas billboard em planos com alpha fade, emitidas diretamente no ponto de contato dos pneus traseiros (`slipRatio > 0.26` ou `wheelspin > 0.3`).
5. **Marcas de Pneu Persistentes (*Skidmarks*)**: Fitas contínuas em cinza-carvão translúcido sobre o asfalto (`y = 0.015`) com desaparecimento gradual após 18 segundos.
6. **Fogo de Escapamento (*Backfire*) e Faíscas**: Rajadas assimétricas de 65–110 ms com núcleo azul (`#44aaff`) e ponta laranja (`#ff6600`) em trocas de marcha e alívios acima de 3600 RPM, além de rajadas de 12–18 faíscas laranjas com gravidade em impactos/raspões laterais (`deltaV > 1.15 m/s`).
7. **Luzes de Freio Reativas e Facho de Faróis Suave**: Lanternas traseiras alternando entre vermelho-âmbar suave (`#cc2900`, intensidade 1.2) e vermelho intenso (`#ff0d00`, intensidade 3.4) no freio com GlowLayer protegido contra vazamento de profundidade. Fachos no asfalto com gradiente elíptico suave sem bordas triangulares.
8. **Áudio AAA V8 Cross-Plane**: Sintetizador Web Audio combinando subgrave pulsante (32–110 Hz) com modulação de ignição (`RPM / 120`), saturação assimétrica (`WaveShaperNode`), filtro de carga dinâmico (450 Hz a 4.8 kHz) e pipocos com eco metálico de 65 ms nas trocas e reduções.
9. **Fundo do Chassi (*Floorpan*)**: Assoalho sólido escuro e caixas de roda internas nos dois veículos (Challenger e i30 N) e NPCs para eliminar a visão vazada do asfalto.
10. **Gramado Low Poly Único e Harmonizado**: Toda a malha de solo, brita e bordas unificada em tom verde-oliva low poly com facetas nítidas, sem texturas fotográficas discrepantes, e matinhos reduzidos em escala (40%).
11. **Cordilheiras e Horizonte sem Morros Próximos**: Reconstrução procedural das montanhas ao fundo com cristas vivas e topos nevados proporcionais (-30% de altura) e remoção total dos morros isolados perto do circuito.
12. **Pórticos Corrigidos e Limpos**: Correção da rotação vertical de painéis e cronômetros, remoção de mostradores estáticos parados nos setores e semáforo de largada com 5 pods desobstruídos.
13. **Vidros com Opacidade e Reflexibilidade Calibradas**: Vidros dos carros com `alpha = 0.49`, intensidade de reflexão de ambiente 2.05, specular 2.30 e acabamento espelhado esportivo.
14. **Painel de Dirigibilidade & Presets Oficiais**: Painel interativo de ajustes de suspensão, aderência, motor e freios com 10 modos oficiais, salvamento local e alternância rápida de modos de condução (`Normal`, `Sport`, `Drift`) via tecla `M` ou HUD.

---

## 11. Lista Priorizada de Melhorias Recomendadas & Evoluções Recalibradas (Padrão Forza Horizon 5)

Abaixo está o roteiro de melhorias técnicas e físicas integradas recentemente e projetadas para as próximas iterações:

### Prioridade Alta (Física, Direção e Transmissão)
1. **Recalibragem de Aderência e Frenagem (Peso Real de Muscle Car)**:
   - Redução de `peakLatAccel` para `[normal: 14.8, sport: 16.2, drift: 14.0]` m/s² e `peakBrakeDecel` base para `[normal: 13.8, sport: 15.0, drift: 13.0]`, eliminando o efeito de "trilho/F1" e exigindo pontos reais de frenagem antes das curvas.
2. **Guinada Baseada em Aderência Dianteira vs. Traseira (Subesterço e Sobresterço)**:
   - Implementação de `frontYawCap` dinâmico em relação ao eixo dianteiro. Excesso de esterço em alta velocidade sem frear gera subesterço progressivo, enquanto perdas de aderência traseira (*power-on oversteer*) liberam rotação orgânica.
3. **Transmissão de 6 Marchas, Curva de Torque por RPM e Wheelspin**:
   - Evolução para câmbio de 6 marchas (`gearRatios: [3.36, 2.38, 1.78, 1.38, 1.10, 0.88]`, `finalDrive: 3.45`), curva de torque baseada em faixa de RPM e patinagem real de arrancada.
4. **Transferência de Peso com Atraso de Suspensão & Scandinavian Flick**:
   - Amortecimento inercial (`smoothLongAccel` e `smoothLatAccel`) e bônus transitório de rotação em reversões rápidas de esterço.

### Prioridade Média (Drift, Direção e Assistências)
5. **Curva de Drift Progressiva (Pacejka Estendido)**:
   - Extensão de `peakSlipRad` e `maxSlipAngleRad` para permitir drifts longos, controláveis e fluidos com escorregamento controlado.
6. **Assistência de Direção e Caster (Forza Style)**:
   - Torque de auto-alinhamento (`selfAlignRate`) que busca o ângulo de equilíbrio da traseira quando o jogador solta o volante durante uma derrapagem.
7. **Modos de Condução Distintos (Normal, Sport, Drift)**:
   - Calibragens de TCS/STM, limites de ângulo de deriva e comportamento de diferencial blocado independentes para cada modo.

### Prioridade Baixa (Câmera, Polimento Visual e Ambiente)
8. **Dinâmica de Câmera Chase com Atraso de Guinada e G-Force**:
   - Atraso angular amortecido na câmera de perseguição e deslocamento longitudinal proporcional à aceleração.
9. **Física de Zebras e Off-Road Solto com Amortecimento Vertical**:
   - Suavização da mola vertical do Havok e comportamento deslizante progressivo em superfícies de terra/grama.
10. **Marcas de Pneu Dinâmicas (*Skidmarks*) e Áudio Posicional 3D para NPCs**:
    - Gerenciamento de fitas de malha no asfalto e spatial audio para os oponentes.

---

## 12. Guia de Continuidade para Outras LLMs

Se você for uma inteligência artificial recebendo este projeto para implementar qualquer alteração:

1. **Nunca quebre o TypeScript**: Sempre compile e verifique com `compile_applet` e `lint_applet` (`npx tsc --noEmit`) antes de encerrar sua tarefa.
2. **Respeite os sistemas existentes**:
   - Para mexer em dirigibilidade e modelos de carros (Challenger R/T ou i30 N), altere `src/engine/carMechanics.ts`.
   - Para mexer em sons, altere `src/engine/soundEngine.ts` ou execute `python3 scripts/build_car_audio.py` com o Csound instalado.
   - Para mexer na pista, cenário, céu, montanhas ou iluminação, altere `src/engine/mapLayout.ts` e `src/engine/worldMap.ts`. Lembre-se que o `skyDome` e as nuvens **nunca** devem ter parent (`parent = null`) para que `infiniteDistance = true` funcione e acompanhe a câmera pelo circuito.
   - Para mexer em câmeras ou loop de cena, altere `src/engine/studioScene.ts`.
   - Para mexer no HUD ou nos controles em tela, altere `src/components/DrivingControls.tsx` e `src/App.tsx`.
3. **Mantenha a identidade do projeto**: É um simulador simcade estético e sonoro refinado, com suporte ao Dodge Challenger R/T 1970 clássico e ao Hot Hatch i30 N.
