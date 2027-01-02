# Garimpo em comunidades, repositórios e sites independentes — 12 opções CC0 / CC BY 4.0

**Consulta:** 01/01/2027  
**Escopo desta rodada:** comunidades, repositórios abertos e sites independentes — GitHub, Mint.gg, Polyfork, itch.io, Sketchfab (login grátis), Poly Pizza e OpenGameArt.  
**Critério obrigatório:** licença **CC0 1.0** ou **CC BY 4.0** que permita **uso comercial em jogo publicado**; nada pago; sem marcas/emblemas reais; sem repetir Daniel Zhabotinsky, Quaternius Cars Pack, Kenney Car Kit, Grab3D Cozy Cars/Cozy Retro, Comrade1280 Generic passenger pack, mk2design Generic SUV, os 14 modelos de `carros_novos_sketchfab.jpg` nem os 10 packs de `carros_novos_packs.jpg`.

> **Atualização recebida durante o garimpo:** o usuário liberou **qualquer ano** (clássicos antigos, 70–2000, modernos 2010–2020s), **elétricos/híbridos/futuristas** e faixa de **~8–40 mil faces** (os muito leves foram marcados como “LEVE <8k”). A folha e este relatório já estão nessa versão ampliada.

**Folha de contato:** [`carros_garimpo_comunidade.jpg`](./carros_garimpo_comunidade.jpg) (PIL, 1920×2280, 12 opções)  
**Prévias:** [`garimpo_comunidade/`](./garimpo_comunidade/) (12 cartões 1280×720 recortados de imagens oficiais) e [`garimpo_comunidade/originais/`](./garimpo_comunidade/originais/) (imagens oficiais completas).

---

## Resposta rápida — top 5 mais parecidos com o padrão Daniel

| Posição | Opção | Por que parece Daniel | Pronto para usar? | Login? |
|---:|---|---|---|---|
| 1 | **Blender Vehicles** (`mcfletch`, itens #04/#05) | É o mais próximo em fidelidade: carroceria suave, vidros, cromados, faróis, interior completo, 1950–2024, LOD1 em 24–42 mil tris. | **Não**: os modelos são CC0, mas **não há GLB pronto** no repositório/releases; gerar no Blender 5.3. Scripts são GPL-3.0 e não vão para o jogo. | Não |
| 2 | **Open Cars** (`qfennessy`, itens #01–#03) | 14 carros genéricos (1994–2022), semi-realistas low-poly, interior, rodas separadas, 21,5–38,5 mil tris, GLB pronto. É a melhor opção “baixar e usar”. | **Sim** (GLB direto; frente aponta para −Z e usa `KHR_mesh_quantization`; converter/ajustar eixo). | Não |
| 3 | **Classic Coupe late 70s** (`MaG80`, item #10) | Cupê anos 70/80 bem proporcionado, low-poly semi-realista, 11.188 faces; lembra o clima “Driver” dos modelos antigos do Daniel. | **Sim** (download Sketchfab). | **Sim — login grátis Sketchfab** |
| 4 | **Zuujis — 6 carros de corrida futuristas** (item #06) | Protótipos semi-realistas com 21,8–24,4 mil tris, 10 materiais e interior; ótimos para esportivos/futuristas. Gerados por Codex para Zuujis. | **Sim** (GLB direto, rodas separadas, CC0). | Não |
| 5 | **Mint — 1980s Boxy Sedan** (item #07) | Visualmente é o mais “Daniel-like” dos sedãs 80 disponíveis fora do padrão já mostrado: 19,4 mil tris, proporção e acabamento realistas. | **Ressalva:** gerado por IA (Mint Modeler), **malha única/1 material**, sem rodas separadas; usar como tráfego/fundo ou retrabalhar. | Não |

**Elétricos/futuristas do topo:** `mcfletch/evsedan24` (#05, sedã elétrico 2024, LOD1 40k, visual excelente, mas requer build) e `qfennessy/evhatch22` (#02, hatch elétrico 2022, 21.943 tris, GLB pronto). `Mint Low Poly Electric Car` (#08) é a alternativa CC0 pronta sem login, mas com as mesmas ressalvas de IA/malha única.

**Quem exige login grátis:** somente **#10 MaG80** e **#11 Samize** (ambos Sketchfab; a API de download responde `401 Authentication credentials were not provided` sem conta). Todos os outros baixam sem login: GitHub raw, Mint.gg, Polyfork CDN e itch.io (“No thanks, just take me to the downloads”, conferido no MrJaneLAB).

**Pendência de licença que vale acompanhar:** `artbonvic — Tavriukha Hatchback 1990s` é visualmente excelente (26.238 tris, interior completo, animado, grátis), mas a página e o README do ZIP **não nomeiam licença** (só dizem “free” e “credit not required”). Ficou fora por não ser CC0/CC BY comprovado; se o autor declarar CC0/CC BY por escrito, vira candidato forte.

---

## Tabela principal — 12 opções (todas CC0 ou CC BY 4.0, todas grátis)

> **Legenda:** “Login?” = requer conta gratuita para baixar. “Pode lançar?” = a licença permite uso comercial e distribuição dentro do jogo. Números de faces/tris: quando medidos no GLB, estão marcados; quando vieram da página/API, estão como “faces” ou “tris” conforme a fonte.

| # | Modelo / pacote | Autor · fonte | Link | Categoria / época | Faces / tris | Licença | Download | Formato | Estilo e avaliação | Alertas legais / marcas |
|---:|---|---|---|---|---:|---|---|---|---|---|
| 01 | **Open Cars — pacote com 14 carros** | qfennessy · GitHub | https://github.com/qfennessy/open-cars | Sedã 1998/2018, hatch 2016, hatch elétrico 2022, perua 2015, cupê 2019, roadster 1995, crossover 2021, SUV 2020, minivan 2022, picape 1994/2022, van 2019, city car 2014 | **21.545–38.488 tris** (README; faixa LOD “far” 4.239–7.409) | **CC0 1.0** (`LICENSE` do repo) | **Direto, sem login** (`raw.githubusercontent.com/.../cars/<nome>.glb`) | GLB (glTF 2.0), sem texturas, `KHR_mesh_quantization` | **Muito bom** — semi-realista low-poly, interior, rodas separadas, 14 carros genéricos; é o pacote mais “Daniel-like” já pronto. | Sem nomes/emblemas de montadora (README: “No maker's car was traced, and none has a maker's name or badge”). Frente aponta para −Z; converter para +Z do projeto. |
| 02 | **Open Cars — evhatch22** | qfennessy · GitHub | https://github.com/qfennessy/open-cars/blob/main/cars/evhatch22.glb | Hatch elétrico 2022 | **21.943 tris** (README) | **CC0 1.0** | **Direto, sem login** | GLB | **Muito bom** — hatch elétrico compacto semi-realista, interior, rodas separadas, visual moderno. | Genérico, sem marca. Frente −Z; `KHR_mesh_quantization`. |
| 03 | **Open Cars — pickup94** | qfennessy · GitHub | https://github.com/qfennessy/open-cars/blob/main/cars/pickup94.glb | Picape cabine simples 1994 | **22.013 tris** (README) | **CC0 1.0** | **Direto, sem login** | GLB | **Muito bom** — picape semi-realista com interior e caçamba; combina com o padrão Daniel. | Genérica, sem marca. Frente −Z; `KHR_mesh_quantization`. |
| 04 | **Blender Vehicles — 13 carros (1950–2024)** | mcfletch · GitHub | https://github.com/mcfletch/blender-vehicles | Cupê 1950/1972, muscle 1968, sedã 1968/1976/1984, hatch 1979, roadster 1966, SUV 1990, perua 1979, van 1975 (2), sedã elétrico 2024 | **LOD1: 24k–42k tris; LOD2: 10k–15k; LOD0: 269k–422k** (README) | **Modelos CC0 1.0**; scripts **GPL-3.0** | **Sem GLB pronto** (releases vazias em 01/01/2027); compilar no Blender 5.3 | Fonte Blender/Python → GLB (glTF 2.0) | **Excelente, o mais próximo do Daniel** — interior completo, painel, vidros, cromados; 13 carros genéricos por época. | Modelos declarados CC0 (`asset.copyright`); scripts GPL não precisam ser distribuídos. O README menciona releases, mas a API do GitHub não listou nenhuma release com assets. Revisar semelhança de `muscle68`/`compact84` com carros reais (sem marcas/nomes). |
| 05 | **Blender Vehicles — evsedan24** | mcfletch · GitHub | https://github.com/mcfletch/blender-vehicles | Sedã elétrico 2024 | **LOD1: 40k tris; LOD2: 15k; LOD0: 300k** (README) | **Modelo CC0 1.0**; scripts GPL-3.0 | **Sem GLB pronto**; compilar no Blender 5.3 | Fonte Blender → GLB | **Excelente** — sedã elétrico moderno com teto de vidro, interior completo, visual limpo; o melhor elétrico em estilo Daniel. | Sem marca. Mesma ressalva de build do #04; creditar opcional. |
| 06 | **Zuujis — 6 carros de corrida futuristas** | Zuujis (criados por Codex) · GitHub | https://github.com/zuujis-cc0/free-game-assets-cars | 6 protótipos de corrida futuristas (Bluehour, Broadside, Longnote, Quickstep, Skipjack, Windshift) | **21.775–24.355 tris cada** (medido nos GLBs: 24.355 / 22.681 / 21.978 / 21.775 / 23.849 / 23.595) | **CC0 1.0** (`LICENSE`) | **Direto, sem login** | GLB (0,66–0,76 MB cada), 10 materiais, rodas separadas | **Muito bom** — semi-realista low-poly, silhuetas esportivas/futuristas, interior, paleta colorida; não é cartunesco. | Sem marcas reais. Creditam “Created by Codex for Zuujis”; crédito opcional. Ficam no estilo “superesportivo conceitual”, não em carros de rua. |
| 07 | **Mint — 1980s Boxy Sedan** | Mint.gg | https://mint.gg/free-3d-models/1980s-boxy-sedan | Sedã 1980 | **19.424 tris** (medido: 1 mesh, 1 material, 3 texturas) | **CC0 1.0** | **Direto, sem login** (`/download/1980s-boxy-sedan.glb`, 1,9 MB) | GLB estático (também FBX/OBJ/STL/USDZ no site) | **Bom visual** — sedã quadrado 80 semi-realista low-poly, ótimo para tráfego; porém gerado por IA, malha única, sem rodas separadas/interior visível. | **Gerado por IA (Mint Modeler)**; metadados do site: 1 mesh, 1 material, 3 texturas, estático. Não tem rodas separadas nem interior acessível; para carro dirigível, separar rodas/retrabalhar. Sem marca declarada. |
| 08 | **Mint — Low Poly Electric Car** | Mint.gg | https://mint.gg/free-3d-models/low-poly-electric-car | Elétrico moderno compacto | **19.650 tris** (medido: 1 mesh, 1 material, 3 texturas) | **CC0 1.0** | **Direto, sem login** (`/download/low-poly-electric-car.glb`, 1,4 MB) | GLB estático | **Bom visual** — elétrico branco moderno semi-realista low-poly; bom para tráfego/fundo em cidade moderna; mesmo problema de IA/malha única. | **IA (Mint Modeler)**; malha única, 1 material, rodas não separadas. Dimensões do site: 1,05 × 0,789 × 1,9 m (compacto). Sem marca declarada. |
| 09 | **Polyfork — Retro Cars Kit (7 de 8 carros)** | Polyfork / Lucas Martinic | https://polyfork.dev/kit/racing-cars-kit-660d53 | Boxy sedan 70, convertible 60, hatchback 80, muscle 60, pickup 70, station wagon 70, wedge coupe 80 (+ camper van) | **3.816–4.802 tris** (medido nos 7 GLBs selecionados; catálogo lista até 4.848 no convertible) | **CC BY 4.0** (ou licença Polyfork, à escolha) | **Direto, sem login** (`https://polyfork.dev/cdn/<slug>.glb`) | GLB (também FBX/USD/OBJ e módulo) | **Bom, porém leve** — semi-realista simplificado, silhuetas anos 60–80 bem sacadas; **abaixo da faixa de 8k**; 2 materiais, rodas/portas/glass separados, sem animação. | **Camper van excluída:** emblema circular estilo VW visível na prévia (`originais/polyfork_camper-van_ALERTA_VW.png`). Os 7 carros selecionados não têm emblema de montadora. CC BY exige crédito + link + indicar alterações. |
| 10 | **Classic Coupe late 70s — MaG80** | MaG80 · Sketchfab | https://sketchfab.com/models/d5af9cf37d734f7faf94cd028b658cbb | Cupê esportivo anos 70/80 | **11.188 faces** (API Sketchfab) | **CC BY 4.0** (API: `Attribution`, uso comercial permitido) | **Requer login grátis no Sketchfab**; download pelo botão da página | Formatos definidos pelo Sketchfab (normalmente glTF/OBJ/FBX) | **Muito bom** — cupê semi-realista low-poly, inspirado em Driver/DRIV3R; visual próximo dos cupês antigos do Daniel. | Sem marca/emblema declarado; descrição não cita interior (prévia tem vidros escuros). Conferir arquivo baixado. Creditar MaG80 + link + indicar alterações. |
| 11 | **Substance Futuristic Sports Car — Samize** | Samize / Dennis Haupt (3DHaupt) · Sketchfab | https://sketchfab.com/models/1eee26c0b72342ddbec8601a6d05620d | Superesportivo conceitual futurista (2015) | **16.850 faces** (17.342 vértices) | **CC BY 4.0** | **Requer login grátis no Sketchfab** | Formatos definidos pelo Sketchfab | **Bom** — conceito futurista semi-realista com PBR, pneus expostos e visual sci-fi; destoa um pouco do carro de rua, mas atende “futurista/elétrico”. | Modelo original **“Future Car” de Dennis Haupt (3DHaupt)** (CC BY 4.0, 130.636 faces) e conceito de **Piotr Kupsc**; texturas/upload de **Samize**. Creditar os três. Sem marca real. |
| 12 | **2000s American Sedan — MrJaneLAB** | MrJaneLAB · itch.io | https://mrjanelab.itch.io/low-poly-2000s-american-sedan-lod-included | Sedã americano anos 2000 | **6.020 tris LOD0** (LOD1 4.924; LOD2 1.722; 6 cores) | **CC0 1.0** (página e perfil do autor) | **Grátis, sem login** (`Name your own price` → “No thanks, just take me to the downloads”) | FBX + `.blend` (sem GLB nativo) | **Razoável, porém leve** — low-poly estilizado, limpo, sem texturas; **abaixo da faixa de 8k**, sem interior mencionado. Pacote tem 5 carros CC0 (3.320–6.020 tris). | Sem marcas/emblemas. “No generative AI was used”. Rodas separadas. Converter FBX → GLB. |

---

## Detalhes por opção

### 01–03. Open Cars — qfennessy (GitHub, CC0 1.0)

- **Link:** https://github.com/qfennessy/open-cars  
- **Autor:** qfennessy. Repositório criado em 31/12/2026; `LICENSE` = CC0 1.0.
- **Preço/login:** grátis, sem login; baixe `cars/<nome>.glb` direto do GitHub ou `git clone --depth 1`.
- **Conteúdo (14 carros, um GLB por carro; arquivos “near” de 0,54–0,86 MB e “far” de 0,15–0,24 MB, conforme README):**

| Modelo | Tipo / ano | Tris (README) |
|---|---|---:|
| `city14` | Carro urbano 2014 | 35.912 |
| `hatch16` | Hatch compacto 2016 | 21.545 |
| `evhatch22` | Hatch elétrico 2022 | 21.943 |
| `sedan98` | Sedã 4 portas 1998 | 26.043 |
| `sedan18` | Sedã médio 2018 | 25.283 |
| `wagon15` | Perua 2015 | 37.114 |
| `coupe19` | Cupê esportivo 2 portas 2019 | 23.956 |
| `roadster95` | Roadster 2 lugares 1995 | 25.434 |
| `crossover21` | Crossover compacto 2021 | 38.488 |
| `suv20` | SUV grande 2020 | 33.403 |
| `minivan22` | Minivan 2022 | 29.247 |
| `pickup94` | Picape cabine simples 1994 | 22.013 |
| `pickup22` | Picape cabine dupla 2022 | 29.127 |
| `van19` | Van de carga alta 2019 | 28.549 |

- **Formato/técnica (README):** GLB em metros, rodas como nós próprios (`<car>.wheel.front.left` etc.), **frente para −Z** (o projeto usa +Z), Y para cima, precisa da extensão `KHR_mesh_quantization` (three.js, Babylon.js e Blender leem). Sem texturas: cores por materiais (`paint`, `glass`, `headlamp`, `tail`, `turn`, `reverse`, `rubber`, `chrome`, `trim`, `interior`, `seat`, `whitewall`). Versão “far” (`<nome>.far.glb`) tem 4,2–7,4 mil tris.
- **Estilo:** muito bom; hatch, sedan, perua, cupê, picape e van são proporcionados e têm interior; não são “blocados”.
- **Licença/legal:** CC0 1.0; crédito opcional. O README afirma que são formas genéricas, sem nome ou emblema de montadora. Ainda assim, revisar visualmente antes de publicar (por exemplo, `pickup94` tem grade e faróis de picape americana genérica; sem logotipo).
- **Uso no jogo:** converter −Z → +Z (girar 180° em Y), conferir escala (metros), separar/renomear rodas para `Wheel_FL/FR/RL/RR` e adicionar material PBR do projeto se quiser substituir os materiais lisos.

### 04–05. Blender Vehicles — mcfletch (GitHub; modelos CC0, scripts GPL-3.0)

- **Link:** https://github.com/mcfletch/blender-vehicles  
- **Autor:** mcfletch (Mike Fletcher). `LICENSE` do repositório = GPL-3.0 (scripts); README: “The car models they export, the `.glb` files and the textures in them, are dedicated to the public domain under CC0 1.0”.
- **Disponibilidade:** o README diz que “the releases of this repository are the cars as a content pack of OpenGLContext”, mas em 01/01/2027 a API do GitHub retornou **0 releases** e o repositório não versiona os `.glb`. Portanto **não há arquivo pronto para baixar**; é necessário gerar.
- **Como gerar (README):** Blender 5.3+, `python tools/check.py coupe50`, `blender -b --factory-startup -P tools/run.py -- coupe50 --render --export`; saída em `out/<nome>/<nome>.glb`. Requer um Python com OpenGLContext para o empacotamento, mas o build individual usa `tools/run.py`.
- **Conteúdo (13 carros; tris por LOD em “LOD0 → LOD1 → LOD2 → LOD3”):**

| Modelo | Descrição | Comprimento × largura × altura | Tris LOD0 → LOD1 → LOD2 → LOD3 | Destaque |
|---|---|---|---:|---|
| `cargovan75` | Van de carga europeia cab-over 1975 | 4,14 × 2,15 × 2,15 m | 352k → 32k → 14k → 6,3k | 5 portas, 2 lugares |
| `compact84` | Sedã familiar 4 portas 1984 | 4,29 × 1,95 × 1,41 m | 335k → 29k → 11k → 5,4k | 4 portas, 4 lugares |
| `coupe50` | Cupê hardtop dois tons anos 1950 | 4,13 × 1,80 × 1,58 m | 317k → 41k → 13k → 6,5k | 2 portas, 4 lugares |
| `coupe72` | Cupê esportivo fastback 1972 | 4,30 × 1,95 × 1,38 m | 311k → 24k → 10k → 4,6k | 2 portas, 2 lugares |
| `evsedan24` | **Sedã elétrico 2024** | 4,28 × 2,04 × 1,50 m | 300k → 40k → 15k → 6,9k | 4 portas, 4 lugares |
| `fullvan75` | Van de carga americana 1975 | 5,10 × 2,24 × 2,15 m | 342k → 39k → 14k → 5,8k | 5 portas |
| `hatch79` | Hatch 2 portas 1979 | 3,66 × 1,85 × 1,34 m | 323k → 40k → 12k → 4,9k | 2 portas + tampa |
| `muscle68` | Muscle fastback 2 portas 1968 | 4,94 × 2,09 × 1,36 m | 339k → 33k → 13k → 6,0k | 2 portas, 4 lugares |
| `roadster66` | Roadster 2 lugares anos 1960 | 3,60 × 1,75 × 1,33 m | 269k → 37k → 11k → 5,2k | capota, 4 mostradores |
| `saloon68` | Sedã gran turismo britânico 1968 | 4,90 × 1,92 × 1,56 m | 346k → 33k → 14k → 5,9k | 4 portas, 4 lugares |
| `sedan76` | Sedã americano full-size 1976 | 5,08 × 2,08 × 1,58 m | 338k → 25k → 11k → 5,3k | 4 portas, 4 lugares |
| `suv90` | SUV 4 portas 1990 | 4,66 × 2,08 × 1,76 m | 362k → 38k → 15k → 6,3k | 4 portas + tampa |
| `wagon79` | Perua full-size 1979 com madeira | 5,18 × 2,15 × 1,61 m | 422k → 42k → 15k → 7,6k | 4 portas + tampa |

- **Formato/técnica:** GLB com `MSFT_lod` (4 níveis), assentos `OMI_seat`, extensão `OGLC_vehicle`; frente +Z, Y para cima, metros. 37–41 materiais e 2–3 texturas por carro; LOD0 tem 300k–422k tris (pesado). Para o alvo de 8–40k, usar **LOD1 (24k–42k)** ou **LOD2 (10k–15k)** — ou exportar só o nível desejado.
- **Estilo:** o mais fiel ao Daniel: superfícies arredondadas, vidros, cromados, faróis, interior com painel, volante e bancos; anos 1950–2024.
- **Licença/legal:** modelos/GLBs/texturas CC0; scripts GPL-3.0. Não distribua os scripts dentro do jogo; use apenas os GLBs gerados (o `asset.copyright` de cada GLB declara CC0). Sem nomes/emblemas de montadora; revisar semelhança de formas com carros reais (é arte genérica de época).
- **EV:** `evsedan24` é o elétrico mais bem-acabado do garimpo; `coupe50` cobre o clássico anos 1950.

### 06. Zuujis — 6 carros de corrida futuristas (GitHub, CC0 1.0)

- **Link:** https://github.com/zuujis-cc0/free-game-assets-cars  
- **Autor:** Zuujis / “Created by Codex for Zuujis”; `LICENSE` CC0 1.0; crédito opcional.
- **Preço/login:** grátis, sem login. GLB direto: `https://raw.githubusercontent.com/zuujis-cc0/free-game-assets-cars/main/models/<nome>/<nome>.glb`.
- **Conteúdo (tris medidos nos GLBs):**

| Modelo | Arquivo | Tris | Vértices | Tamanho | Olhar |
|---|---|---:|---:|---:|---|
| Bluehour | `models/bluehour/bluehour.glb` | 24.355 | 24.616 | 0,76 MB | ciano, cockpit fechado, aero |
| Broadside | `models/broadside/broadside.glb` | 22.681 | 22.415 | 0,70 MB | amarelo, long nose, esportivo |
| Longnote | `models/longnote/longnote.glb` | 21.978 | 21.655 | 0,68 MB | roxo, cupê |
| Quickstep | `models/quickstep/quickstep.glb` | 21.775 | 21.007 | 0,66 MB | laranja, cupê |
| Skipjack | `models/skipjack/skipjack.glb` | 23.849 | 22.080 | 0,70 MB | azul, perua/hatch de rally |
| Windshift | `models/windshift/windshift.glb` | 23.595 | 22.250 | 0,70 MB | verde, asa traseira |

- **Técnica:** 11 nós/malhas por carro, 10 materiais (`paint`, `glass`, `trim`, `chrome`, `headlight`, `taillight`, `signal`, `tyre`, `rim`, `interior`), rodas separadas (`wheel_fl/fr/rl/rr`), metros, +Z frente, +Y cima, pneus em Y=0. Sem animação.
- **Estilo:** bom para esportivos/futuristas; semi-realista low-poly, não é PSX nem cartunesco; os faróis/rodas são mais estilizados que nos carros de rua do Daniel.
- **Legal:** CC0; sem marcas/patrocinadores reais. “Criados por Codex” = autoria assistida por IA de código; crédito opcional.

### 07–08. Mint.gg — 1980s Boxy Sedan e Low Poly Electric Car (CC0 1.0, IA)

- **Links:** https://mint.gg/free-3d-models/1980s-boxy-sedan · https://mint.gg/free-3d-models/low-poly-electric-car  
- **Catálogo:** https://mint.gg/free-3d-models/category/cars · https://github.com/mintdotgg/free-3d-models/blob/main/categories/cars.md (646 carros/veículos de rua; 26 elétricos na coleção `electric-cars`).
- **Preço/login:** grátis, CC0, **sem login**. GLB direto: `https://mint.gg/free-3d-models/download/<slug>.glb` (também FBX/OBJ/STL/USDZ para originais Mint).
- **Ficha técnica (medida nos GLBs e nas páginas):**
  - `1980s-boxy-sedan`: 19.424 tris, 1,9 MB, 1 mesh, 1 material, 3 texturas.
  - `low-poly-electric-car`: 19.650 tris, 1,4 MB, 1 mesh, 1 material, 3 texturas; 1,05 × 0,789 × 1,9 m.
- **Estilo:** bom visual — os renders lembram carros low-poly semi-realistas; porém o site declara que o modelo foi **gerado com Mint Modeler** (IA de texto/imagem para GLB). Não são modelos manuais com topologia de jogo: malha única, sem rodas separadas, sem interior acessível; rodas/partes precisam ser cortadas e reorganizadas para `carRig`.
- **Outros CC0 do mesmo catálogo (não usados nos cartões):**
  - `1950s-classic-station-wagon` — 19.918 tris, 2,6 MB (perua clássica; IA/malha única) — https://mint.gg/free-3d-models/1950s-classic-station-wagon
  - `futuristic-concept-car` — 19.708 tris, 1,4 MB (conceito futurista em forma de cápsula; IA) — https://mint.gg/free-3d-models/futuristic-concept-car
  - `1980s-square-body-pickup` — 19.762 tris (picape 80; IA) — https://mint.gg/free-3d-models/1980s-square-body-pickup
  - Coleção elétrica (26 modelos, 18,5k–19,9k tris): https://mint.gg/free-3d-models/collection/electric-cars
- **Alerta:** `futuristic-electric-pickup` lembra a silhueta da Cybertruck (trade dress); evitar ou descaracterizar. `futuristic-concept-car` é genérico. Todos são CC0, mas a política de IA do projeto deve ser considerada; e a topologia de malha única é inadequada para o carro principal sem retrabalho.

### 09. Polyfork — Retro Cars Kit (CC BY 4.0 ou licença Polyfork)

- **Kit:** https://polyfork.dev/kit/racing-cars-kit-660d53 · **Catálogo:** https://github.com/lucas-martinic/polyfork-catalog · **Licença:** https://polyfork.dev/licensing
- **Autor:** Polyfork (repositório mantido por Lucas Martinic). Os arquivos de malha dos modelos grátis são oferecidos sob **CC BY 4.0** ou sob a licença Polyfork (sem crédito, mas sem redistribuir os arquivos). Para usar CC BY 4.0, credite “by Polyfork (link), CC BY 4.0” e indique alterações.
- **Preço/login:** grátis, sem login; GLB direto em `https://polyfork.dev/cdn/<slug>.glb`.
- **Carros do kit (tris do catálogo):**

| Modelo | Tris | URL do GLB | Situação |
|---|---:|---|---|
| Boxy-sedan-70s | 4.802 | https://polyfork.dev/cdn/boxy-sedan-70s-7d55f7.glb | **Incluído** |
| Convertible-60s | 3.861 medido (catálogo: 4.848) | https://polyfork.dev/cdn/convertible-60s-b76f89.glb | **Incluído** |
| Hatchback-80s | 4.628 | https://polyfork.dev/cdn/hatchback-80s-e95554.glb | **Incluído** |
| Muscle-car-60s | 4.718 | https://polyfork.dev/cdn/muscle-car-60s-524d46.glb | **Incluído** |
| Pickup-truck-70s | 3.816 | https://polyfork.dev/cdn/pickup-truck-70s-8c0080.glb | **Incluído** |
| Station-wagon-70s | 4.702 | https://polyfork.dev/cdn/station-wagon-70s-11d67b.glb | **Incluído** |
| Wedge-coupe-80s | 3.912 | https://polyfork.dev/cdn/wedge-coupe-80s-9f8b5e.glb | **Incluído** |
| Camper-van | 4.562 | https://polyfork.dev/cdn/camper-van-8d10e2.glb | **Excluído — emblema circular estilo VW visível na prévia** |

- **Estilo/técnica:** semi-realista simplificado, paleta retrô; **3.816–4.802 tris medidos** por carro, **abaixo da faixa de 8k** — bom para trânsito/personagens secundários, não para herói em close. Os 7 GLBs têm 2 materiais, rodas (`wheel-fl/fr/rl/rr`), direção, portas e vidros como nós separados, sem animação; não há nó de interior (cabine simplificada).
- **Alerta legal:** o camper van tem emblema estilo Volkswagen (marca real); remova-o se for usar, ou prefira os outros 7. Os 7 carros não têm logotipo de montadora; revisar semelhanças genéricas (ex.: `boxy-sedan-70s` tem grade vertical típica dos anos 70).

### 10. Classic Coupe late 70s — MaG80 (Sketchfab, CC BY 4.0, login grátis)

- **Link:** https://sketchfab.com/models/d5af9cf37d734f7faf94cd028b658cbb · **Autor:** https://sketchfab.com/mag80
- **Preço/login:** grátis; **requer login grátis no Sketchfab** (API `/download` retorna 401 sem autenticação).
- **Ficha:** 11.188 faces (API), licença CC BY 4.0 (`Attribution`, uso comercial permitido), `isDownloadable: true`. A página não detalha formatos; o Sketchfab costuma oferecer glTF/OBJ/FBX conforme o upload.
- **Estilo:** cupê esportivo anos 70/80, low-poly semi-realista, inspirado em *Driver: You Are the Wheelman / DRIV3R*; sem logotipo de montadora. Descrição não menciona interior; a prévia mostra vidros escuros (tratar como exterior).
- **Legal:** creditar “Classic coupe from the late 70s” por MaG80 (link), CC BY 4.0, e indicar alterações.

### 11. Substance Futuristic Sports Car — Samize / Dennis Haupt (Sketchfab, CC BY 4.0, login grátis)

- **Link:** https://sketchfab.com/models/1eee26c0b72342ddbec8601a6d05620d · **Original:** https://sketchfab.com/models/hliAt7xc6YU2XjXh5G4lzmQwFmR (“Future Car”, 3DHaupt/Dennis Haupt, CC BY 4.0, 130.636 faces).
- **Preço/login:** grátis; **requer login grátis no Sketchfab**.
- **Ficha:** 16.850 faces, 17.342 vértices, CC BY 4.0, `isDownloadable: true`.
- **Autoria/créditos:** modelo original “Future Car” de **Dennis Haupt (3DHaupt)**, conceito de **Piotr Kupsc**; esta versão com texturas de concurso Substance é de **Samize** (2015). Creditar os três (Dennis Haupt, Piotr Kupsc e Samize) + links + indicar alterações.
- **Estilo:** superesportivo conceitual futurista com pneus expostos, PBR, visual sci-fi; semi-realista, mas não é carro de rua cotidiano. Bom para “futurista/elétrico” se o jogo aceitar um conceito mais radical. Sem marca real.

### 12. MrJaneLAB — 5 carros CC0 no itch.io (item 12 = 2000s American Sedan)

- **Item 12:** https://mrjanelab.itch.io/low-poly-2000s-american-sedan-lod-included
- **Outros 4 gratuitos CC0 do mesmo autor:**
  - Low Poly Hatchback (LOD): https://mrjanelab.itch.io/low-poly-hatchback-lod-included — 3.378 tris LOD0 (1.250 body + 532/roda), 2.173 LOD1, 1.303 LOD2; 3 cores; FBX + Blend.
  - Low Poly Large Sedan (LOD): https://mrjanelab.itch.io/free-low-poly-large-sedan-lod-included — 3.320 tris LOD0 (1.158 body + 532/roda), 2.116 LOD1, 931 LOD2; “baseado em um famoso sedã americano full-size dos anos 90/início dos 2000” (sem citar marca).
  - Low Poly Mid-size Sedan (LOD): https://mrjanelab.itch.io/low-poly-midsize-sedan-lod-included — 4.293 tris LOD0 (1.158 body + 632/roda), 3.025 LOD1, 907 LOD2; “baseado em um sedã americano midsize clássico dos anos 90” (sem citar marca).
  - Low Poly 2010s German Station Wagon (LOD): https://mrjanelab.itch.io/low-poly-2010s-german-station-wagon-lod-included — 4.138 tris LOD0 (1.531 body + 632/roda), 2.986 LOD1, 1.791 LOD2.
- **Preço/login:** grátis (Name your own price; “No thanks, just take me to the downloads”), sem login. `No generative AI was used`. Licença CC0 1.0 (página e perfil do autor).
- **Formato:** FBX + `.blend`, sem GLB nativo; materiais coloridos sem texturas externas; rodas separadas.
- **Estilo:** low-poly estilizado/limpo, **3,3–6,0 mil tris** (abaixo de 8k); sem interior mencionado; bom como opção leve/tráfego, não como herói detalhado.
- **Legal:** sem marcas/emblemas; o Large/Mid-size dizem “baseado em” um tipo famoso, sem nome — revisar semelhança se necessário.

---

## Outras opções CC0/CC BY 4.0 verificadas (fora dos 12 cartões)

| Opção | Fonte | Licença | Faces/tris | Por que ficou fora | Link |
|---|---|---|---:|---|---|
| Mint — 1950s Classic Station Wagon | Mint.gg | CC0 1.0 | 19.918 tris | IA/malha única; boa alternativa de perua clássica | https://mint.gg/free-3d-models/1950s-classic-station-wagon |
| Mint — 1980s Square Body Pickup | Mint.gg | CC0 1.0 | 19.762 tris | IA/malha única; já há picape melhor (#03) | https://mint.gg/free-3d-models/1980s-square-body-pickup |
| Mint — Futuristic Concept Car | Mint.gg | CC0 1.0 | 19.708 tris | IA/malha única; conceito cápsula, não carro de rua | https://mint.gg/free-3d-models/futuristic-concept-car |
| Mint — coleção elétrica (26 modelos) | Mint.gg | CC0 1.0 | 18.496–19.906 tris | IA/malha única; boa fonte futura para tráfego EV | https://mint.gg/free-3d-models/collection/electric-cars |
| Spectral GT RS | JaronKBragg7337 · GitHub | CC0 1.0 | 151.722 tris (medido) | Acima do alvo de 40k; esportivo detalhado com 4 animações; possível decimar | https://github.com/JaronKBragg7337/spectral-gt-rs |
| Open Cars — outros 11 carros | qfennessy · GitHub | CC0 1.0 | 21.545–38.488 tris | Já listados na tabela do pacote #01 | https://github.com/qfennessy/open-cars |

---

## Triados e descartados (alertas de marca, licença, preço ou estilo)

### Licença não comprovada / restritiva

| Item | Fonte | Faces | Licença declarada | Motivo do descarte |
|---|---|---:|---|---|
| **Tavriukha Hatchback 1990s** | artbonvic · itch.io — https://artbonvic.itch.io/tavriukha-hatchback-1990s | 26.238 tris; interior completo; 21 visuais; animado | Página/README: “free”, “credit is not required” — **sem nome de licença** | Visualmente seria top 3, mas não é CC0/CC BY comprovado; baixei o ZIP `.blend` grátis e o README não traz licença. Também evoca o ZAZ Tavria real (sem logos, placa “EUROPE”). Pedir declaração CC0/CC BY ao autor se quiser usar. |
| **Low-Poly City Cars (free tier: 1 carro)** | Harning · itch.io — https://harning.itch.io/low-poly-city-cars | 12.400–16.200 tris/carro; interior completo | Licença própria: uso comercial OK, **proíbe revender/redistribuir** | Não é CC0/CC BY (licença própria); grátis só 1 carro (City Car); os demais são pagos. Boa qualidade, mas fora do critério estrito. |
| **Free Low Poly Cars — 5 City Cars** | FanZero Studio · itch.io — https://fanzerostudio.itch.io/5-free-low-poly-cars | 7k–10k tris | Licença própria: “Commercial use, no reselling the files” | Não é CC0/CC BY; flat colours, sem interior; baixo detalhe. |
| **Low Poly Supercars — Free Sample (Roadster)** | EH98 · itch.io — https://eh98.itch.io/low-poly-supercars-free-sample-roadster-with-opening-doors | ~5.100 tris | “Royalty-free, commercial use allowed” (licença própria) | Não é CC0/CC BY; flat-shaded, abaixo de 8k, mais estilizado. |
| **25 Realistic Cars** | Polyy.AI · itch.io — https://polyyai.itch.io/25-realistic-cars | 460k–558k tris/carro | 3 carros CC0; 22 com licença própria “não vender/compartilhar” | Acima de 40k, janelas opacas, sem interior, IA; majoritariamente licença restritiva. |
| **Spectral GT RS** (se o orçamento for rígido) | GitHub | 151.722 tris | CC0 1.0 | Acima de 40k; listado nas outras opções. |

### Marca real / trade dress (não entram na folha principal)

| Item | Fonte | Faces | Licença | Alerta |
|---|---|---:|---|---|
| **70 muscle car** | Wardster · Sketchfab — https://sketchfab.com/models/31c9bfbf27d14f96aaec46a0d4d99bd4 | 9.962 | CC BY 4.0 | Descrição: “based on the 68 Plymouth Barracuda” (Plymouth/Chrysler). Ótimo interior e partes separadas, mas é design de carro real. |
| **Retro Car 90s** | manojkmpr · Sketchfab — https://sketchfab.com/models/4d31a07f6583483a9dd2ef6c2e2961d2 | 18.866 | CC BY 4.0 | Autor: “old mustang like car” — inspiração direta em Ford Mustang. |
| **Low-Poly Car No. 1** | Arcturus3D · Sketchfab — https://sketchfab.com/models/d77a948b14044894bd24f9ef4ee83c5c | 18.351 | CC BY 4.0 | Sedã de luxo moderno com grade estilo Audi “singleframe”; risco de trade dress (sem marca declarada). |
| **Retrowave LowPoly Car (Remake)** | BetelgeuseMan · Sketchfab — https://sketchfab.com/models/81c1d168da1a42e0a554dc295e289044 | 29.604 | CC BY 4.0 | Tag `testarossa` (Ferrari) + visual estilizado/toon; não é semi-realista. |
| **1999 Allerauto Wolf** | NNXST · Sketchfab — https://sketchfab.com/models/92766c632ee14d21ab8aef3bf5c89f15 | 5.252 | CC BY 4.0 | Autor usou blueprint do VW Golf e traseira inspirada no Seat Ibiza; abaixo de 8k. |
| **Generic USA/EU Station wagon** | Anserkon · Sketchfab — https://sketchfab.com/models/c14f271c9d414b8e8d25e7cec3bb44f5 | 18.481 | CC BY 4.0 | Descrição: “Un-copyrighted VW Passat 2010” — marca real. |
| **Low Poly 1970s Generic Muscle Car** | Unknownfromradio · Sketchfab — https://sketchfab.com/models/548cb08de00e4d2ba8539ca8083d768e | 6.991 | CC BY 4.0 | Inspirado em Ford Mustang Boss 429 e Dodge Charger 440 Magnum; abaixo de 8k. |
| **Muscle Car 3D Model (“FireGTO”)** | brightretro · OpenGameArt — https://opengameart.org/content/muscle-car-3d-model | não medido | CC BY | Texturas `Badge.bmp`, `Badge_A.bmp` e nome “FireGTO” remetem a Pontiac GTO; risco de marca. |
| **Vivekkk-1/3D-Models** | GitHub — https://github.com/Vivekkk-1/3D-Models | vários | incerta | Coleção com BMW, Ferrari, Bugatti, Toyota, Dodge etc.; o próprio README manda verificar licença. Não usar. |
| **Polyfork — Camper-van** | Polyfork | 4.562 | CC BY 4.0 / Polyfork | Emblema circular estilo VW visível; removível, mas optamos por excluir. |
| **Mint — Futuristic Electric Pickup** | Mint.gg | 19.618 | CC0 1.0 | Silhueta muito próxima da Tesla Cybertruck (trade dress); evitar ou descaracterizar. |
| **Faithful/60s-70s vehicles from OpenGameArt** | vários | — | — | `Car VW Corradon` (CC0), `Low poly ford focus` (GPL/CC BY-SA), `Broken, rusty Volvo car` (CC BY-SA), `Willys Jeep` (CC BY-SA/GPL), `UAZ-452` (CC0, truck) etc.: marcas reais e/ou licenças inadequadas. |

### Baixo detalhe / estilo fora do padrão (CC0/CC BY, mas não entram)

| Item | Fonte | Faces/tris | Motivo |
|---|---|---:|---|
| **Ultimate 3D Car Assets Pack (20 carros)** | Lyricsz · OpenGameArt — https://opengameart.org/content/ultimate-3d-car-assets-pack-w-interiors-and-animations | 1.148–2.248 tris (medido nos GLBs) | CC0, 20 carros com interior/animação, mas brinquedo/blocado e muito abaixo de 8k. |
| **German 70s hatchback lowpoly** | artie31 · OpenGameArt — https://opengameart.org/content/german-70s-hatchback-lowpoly | FBX de 103 KB (não medido; visual simples) | CC BY (crédito apreciado), mas baixo detalhe e arquivo pequeno; não atinge o padrão Daniel. |
| **Low Poly American Muscle Car** | T Allen Studios · OpenGameArt | 2.020 tris | CC BY 4.0, facetado/estilizado, abaixo de 8k. |
| **PSX / voxel / blockbench cars** | GGBotNet, Zenthrall, NibStudio, Sneznyj Voxel Cars, Chucky Assets, the_Atr0city, bricchi etc. | 300–9.900 tris | CC0/CC BY em alguns casos, mas PSX/voxel/cartoon, não semi-realista Daniel. |
| **Poly Pizza (Poly by Google, Nick Ladd, J-Toastie etc.)** | poly.pizza | ~1–3k | Modelos “Car”, “Convertible”, “80s Car” etc.: CC BY 3.0 (Poly by Google) ou baixo detalhe; não é CC BY 4.0 nem tem o acabamento procurado. KayKit/Quaternius já mostrados. |
| **Outros packs já vistos** | Quaternius, Kenney, Grab3D, Comrade1280, mk2design, Cosmo, RGS_Dev, Devil’s Workshop, reodesuxz, Vuena, Daniel Quevedo, kkyqr Rally Cars | — | Já estavam nas folhas anteriores; não repetidos. |

---

## Como creditar (obrigatório para CC BY 4.0; opcional para CC0)

**Modelo CC BY 4.0 — formato recomendado (tela de créditos e/ou documentação):**

> **“Classic coupe from the late 70s”** por **MaG80** — Sketchfab — https://sketchfab.com/models/d5af9cf37d734f7faf94cd028b658cbb — licença **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/). Modificado: [sim/não; descrever brevemente].

> **“Substance Futuristic Sports Car”** — modelo original **“Future Car”** por **Dennis Haupt (3DHaupt)** (https://sketchfab.com/models/hliAt7xc6YU2XjXh5G4lzmQwFmR), conceito de **Piotr Kupsc**, texturas/versão por **Samize** (https://sketchfab.com/models/1eee26c0b72342ddbec8601a6d05620d) — **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/). Modificado: [sim/não].

> **Polyfork — Retro Cars Kit:** “**[Nome do modelo]** by **Polyfork** (https://polyfork.dev/asset/<slug>), **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/). Modificado: [sim/não].”  
> Ex.: “Boxy-sedan-70s by Polyfork (https://polyfork.dev/asset/boxy-sedan-70s-7d55f7), CC BY 4.0. Modificado: não.”

A CC BY 4.0 permite copiar, adaptar e distribuir para uso comercial, desde que: (1) o autor seja creditado; (2) o link da licença seja incluído; (3) alterações sejam indicadas. Não há obrigação de compartilhar o modelo modificado sob a mesma licença.

**CC0 1.0 (crédito opcional, mas recomendado):** Open Cars/qfennessy; Blender Vehicles/mcfletch (modelos; scripts GPL-3.0); Zuujis/Codex; Mint.gg; MrJaneLAB. Guarde o `LICENSE`/recibo de download e a data.

---

## Observações práticas para integrar no jogo

1. **Padrão do projeto:** GLB glTF 2.0, Y para cima, frente +Z, metros, pneus em Y=0, hierarquia `BodyShell`, `InteriorGroup`, `Wheel_FL/FR/RL/RR`. Nenhum modelo deve ir direto para `public/models/` sem conversão/validação.
2. **Open Cars (#01–#03):** frente −Z (girar 180° em Y) e extensão `KHR_mesh_quantization`; rodas já são nós próprios, mas renomear para o padrão; sem texturas (materiais lisos) — trocar por PBR do projeto. Os GLBs “far” (4,2–7,4k tris) podem servir de LOD de distância.
3. **Blender Vehicles (#04–#05):** gerar GLB no Blender 5.3; usar **LOD1 (24–42k)** ou **LOD2 (10–15k)** para caber no orçamento; o GLB já vem com `MSFT_lod` e extensões de veículo, mas o jogo precisará mapear os nós/rodas para `carRig`. 37–41 materiais por carro: agrupar por material para reduzir draw calls.
4. **Zuujis (#06):** GLB pronto, rodas separadas, frente +Z; 10 materiais nomeados; ótimo para carros de corrida; não tem animação.
5. **Mint (#07–#08):** malha única/1 material; para usar como carro dirigível, separar as quatro rodas e reorganizar a hierarquia; para tráfego estático, funciona direto. Pesar a disclosed use of AI generativa.
6. **Polyfork (#09):** 7 GLBs pequenos (3,8–4,8k tris, medidos); rodas, direção, portas e vidros já são nós separados (2 materiais, sem animação); bom para LOD distante/tráfego — conferir pivôs das rodas antes de dirigir.
7. **Sketchfab (#10–#11):** baixar exige conta grátis; conferir formatos e eixos do arquivo exportado; o `Future Car` original tem 130k faces e o `Substance` 16,8k — escolher o menor.
8. **MrJaneLAB (#12):** FBX + Blend; converter para GLB, verificar orientação/escala; sem interior; usar como carro secundário.

---

## Fontes das prévias

- Open Cars: `https://raw.githubusercontent.com/qfennessy/open-cars/main/pictures/<modelo>.jpg` e `pictures/front.jpg`.
- Blender Vehicles: `https://raw.githubusercontent.com/mcfletch/blender-vehicles/main/docs/cars/<modelo>.jpg`.
- Zuujis: `https://raw.githubusercontent.com/zuujis-cc0/free-game-assets-cars/main/previews/<nome>.png`.
- Mint: `https://mint.gg/free-3d-models/<slug>.webp`.
- Polyfork: `https://polyfork.dev/files/<slug>-<id>/renders/hero.png`.
- MaG80: thumbnail oficial retornado pela API do Sketchfab (720×405).
- Samize: thumbnail oficial retornado pela API do Sketchfab (720×405).
- MrJaneLAB: `https://img.itch.zone/...` (galeria oficial da página; `mrjanelab_2000s_3.jpg` = vista lateral).

**Data de consulta:** 01/01/2027. Preços e disponibilidade podem mudar; reconfira a licença na página antes de publicar o jogo.
