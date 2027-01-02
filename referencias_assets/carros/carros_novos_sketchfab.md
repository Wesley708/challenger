# Novos carros low-poly no Sketchfab — 14 opções CC BY 4.0 para uso comercial

**Resumo:** 14 modelos de **14 autores diferentes**, todos **baixáveis** (`isDownloadable: true`), todos com licença **CC BY 4.0** (a API do Sketchfab retorna `label: "CC Attribution"`, `slug: "by"`, `fullName: "Creative Commons Attribution"`, `url: http://creativecommons.org/licenses/by/4.0/` e `requirements: "Author must be credited. Commercial use is allowed."`).

- **Pode lançar o jogo comercialmente?** **Sim, para todos os 14** — a CC BY 4.0 permite uso comercial e distribuição dentro do jogo, inclusive jogo vendido.
- **Exige crédito?** **Sim, para todos os 14** — a CC BY 4.0 exige atribuição ao autor. Nenhum dos selecionados é CC0.
- **CC0:** nenhum carro low-poly de uso geral sob CC0 foi encontrado nas buscas (os itens CC0 retornados eram karts, carrinhos, props ou peças de museu). Por isso a seleção é 100% CC BY 4.0.
- **Marcas/logotipos:** os 14 modelos não exibem nomes ou logotipos de montadoras reais. O item **#14** tem um alerta leve (emblema circular genérico + texto `POLICE`) e o **#07** não inclui texturas; detalhes na tabela.
- **Faces:** 12 dos 14 têm menos de 6 mil faces; apenas **#08** (23.180) e **#09** (17.637) passam de 10 mil — ainda assim ficam abaixo de 30 mil. Soma total: **81.620 faces**.

## Arquivos entregues

| Arquivo | Conteúdo |
|---|---|
| `referencias_assets/carros/carros_novos_sketchfab.jpg` | Folha de contato (PIL) 1920×1670, 4 colunas, 14 miniaturas 720×405 com nome, autor, faces, licença, status de download e de uso comercial. |
| `referencias_assets/carros/carros_novos_sketchfab.md` | Este relatório. |
| `referencias_assets/carros/novos_sketchfab/01_*.jpg` … `14_*.jpg` | Miniaturas 720×405 baixadas da API (numeração igual à da tabela). |
| `referencias_assets/carros/novos_sketchfab/catalogo.json` | Metadados completos dos 14 itens (UID, URLs, licença, faces, tags, observação). |

## Como a seleção foi feita

- Consulta via API pública v3 do Sketchfab em **01/01/2027**: `GET /v3/search?type=models&downloadable=true&license=by|cc0&q=...` com ~60 termos (ex.: `low poly car`, `lowpoly car`, `generic car`, `low poly sedan`, `low poly hatchback`, `low poly suv`, `low poly pickup`, `low poly van`, `low poly muscle car`, `low poly sports car`, `low poly race car`, `low poly retro car`, `psx car`, `stylized car`, `car pack low poly`, `fictional car` etc.).
- Validação individual de cada finalista via `GET /v3/models/<uid>`: `license.slug`, `license.label`, `license.fullName`, `license.url`, `license.requirements`, `isDownloadable`, `price`, `faceCount`, `user`, `viewerUrl`, `thumbnails`.
- Filtro de licença: **somente** `by` (CC BY 4.0) ou `cc0` foram consultados. Ficaram de fora, na origem, **CC BY-NC, CC BY-NC-SA, CC BY-ND, CC BY-NC-ND e CC BY-SA**, além de modelos pagos, não baixáveis ou sem licença declarada.
- Foram excluídos os já mostrados anteriormente (todos os modelos de Daniel Zhabotinsky, `Generic passenger car pack` de Comrade1280, `Lowpoly Generic SUV` de mk2design, Celica e correlatos).
- Um modelo por autor na folha principal, para maximizar a variedade (14 autores).

## Tabela principal — 14 recomendados (todos CC BY 4.0, todos baixáveis)

> **Legenda:** "Pode lançar comercialmente?" = uso comercial + distribuição no jogo permitidos pela licença. "Exige crédito?" = atribuição obrigatória (CC BY 4.0). Números de faces no formato pt-BR.

| # | Modelo | Autor | Categoria | Faces | Licença | Baixável? | Pode lançar comercialmente? | Exige crédito? | Observação legal / alerta |
|---:|---|---|---|---:|---|---|---|---|---|
| 01 | [Lowpoly car pack](https://sketchfab.com/3d-models/lowpoly-car-pack-94fcef58d8d04af2b6bf42f2949227eb) | [scailman](https://sketchfab.com/scailman) | Sedã compacto (10 cores) | 4.774 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente. **Atenção:** é **1 sedã em 10 variantes de cor** (amarelo, branco, laranja, azul, vermelho, verdes, mostarda, marrom), não 10 carros distintos. |
| 02 | [Generic Step Van](https://sketchfab.com/3d-models/generic-step-van-68ab3e12759a463487f86ecaa798ba59) | [Bogdan Strielecki](https://sketchfab.com/strielecki) | Van de entregas | 2.060 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; van genérica estilizada. |
| 03 | [Low Poly Pickup Truck](https://sketchfab.com/3d-models/low-poly-pickup-truck-107eee5085634f86b8d362f6b5674687) | [_its_sagar_bro](https://sketchfab.com/_its_sagar_bro) | Picape | 2.732 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; inclui mapas Diffuse, AO, Roughness e Metallic. |
| 04 | [Gameready - Low Poly Hatchback](https://sketchfab.com/3d-models/gameready-low-poly-hatchback-8f8e0094d55c4dcb8faf08eca92f2d7f) | [Hasan](https://sketchfab.com/Hasan_M) | Hatchback | 2.204 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; hatch genérico simples (testado em Unity 2020 com Wheel Collider). |
| 05 | [Low Poly SUV](https://sketchfab.com/3d-models/low-poly-suv-e4877e8f099540d4a759e7bcbb9f7b60) | [Dwight](https://sketchfab.com/RNA-Studio) | SUV / 4x4 | 2.754 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; autor declara criação original, otimizada para mobile. |
| 06 | [Classic Muscle car](https://sketchfab.com/3d-models/classic-muscle-car-641efc889e5f4543bae51d0922e6f4b3) | [Lexyc16](https://sketchfab.com/Lexyc16) | Muscle anos 70 | 5.594 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; muscle genérico com interior; muito popular (471 likes). |
| 07 | [60s Muscle Car Orange](https://sketchfab.com/3d-models/60s-muscle-car-orange-aba617c658ff4675b44850708facec56) | [AngelGS](https://sketchfab.com/AngelGS) | Muscle anos 60 | 962 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente. **Atenção:** o autor informa que o modelo **não inclui texturas** (usa materiais/cores lisas). |
| 08 | [Generic Car 8](https://sketchfab.com/3d-models/generic-car-8-1af682d01fa04fd08485069ebe71ceab) | [Giimann](https://sketchfab.com/giimann) | Cupê conceito futurista | 23.180 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; cupê genérico futurista. É o mais pesado da seleção (23.180 faces), ainda abaixo de 30 mil. |
| 09 | [Stylized SUV Car](https://sketchfab.com/3d-models/stylized-suv-car-b919f6125e0e42d999d27d3a8aa5c0be) | [Nirvana Studio](https://sketchfab.com/nirvanastudio) | SUV moderno estilizado | 17.637 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem logotipo/marca aparente; silhueta genérica de SUV premium. A descrição diz "modeled and textured by pr1me_3d"; creditar como **Nirvana Studio / pr1me_3d**. |
| 10 | [Stylized Racing Car](https://sketchfab.com/3d-models/stylized-racing-car-277e9a783e3e44e4af934573d344f4d1) | [morajabizade](https://sketchfab.com/Rajdesign) | Carro de corrida | 5.581 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem patrocinador/montadora real aparente; pneus trazem a palavra genérica `SPEED` e chamas; carro de corrida conceitual. |
| 11 | [Low Poly - Retro Car [FREE] Download](https://sketchfab.com/3d-models/low-poly-retro-car-free-download-19080e4fe1ec43b3b75e063230f9685f) | [IQINSO](https://sketchfab.com/iqinso) | Esportivo oitentista | 5.656 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; cupê esportivo retrô genérico. |
| 12 | [Lowpoly Car](https://sketchfab.com/3d-models/lowpoly-car-0131d08f77284aea9c62ad6de74edc0b) | [Wordofcurse](https://sketchfab.com/Wordofcurse) | Cupê esportivo anos 80 | 5.446 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; cupê esportivo/muscle genérico dos anos 80. |
| 13 | [Low-Poly Sports Car](https://sketchfab.com/3d-models/low-poly-sports-car-8aad1c206c0e428bb867b80964635fb2) | [Ayra13](https://sketchfab.com/Ayra12) | Esportivo pixel/Blockbench | 504 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem marca/logotipo aparente; estilo pixel/Blockbench, 504 faces (o mais leve da seleção). |
| 14 | [Generic Police Car](https://sketchfab.com/3d-models/generic-police-car-234a4196663347348b1d46e29f56a712) | [JUSTGAME](https://sketchfab.com/JUSTGAME) | Viatura policial | 2.536 | CC BY 4.0 | Sim | **Sim** | **Sim** | **Alerta leve:** tem texto genérico `POLICE` e um emblema circular genérico/ilegível no grille (não é logotipo de montadora); silhueta de viatura moderna genérica. Se quiser risco zero, prefira a alternativa limpa `Lowpoly Sports Car` (TanishaBerry) da lista abaixo. |

### Como creditar (obrigatório para os 14)

Inclua na tela de créditos do jogo (e/ou nos arquivos de documentação/distribuição) um texto equivalente a:

> **Lowpoly car pack** por **scailman** — Sketchfab — https://sketchfab.com/3d-models/lowpoly-car-pack-94fcef58d8d04af2b6bf42f2949227eb — licença CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Modificado: [sim/não; descrever brevemente se alterou o modelo].

A CC BY 4.0 permite copiar, adaptar e distribuir o modelo, inclusive comercialmente, desde que: (1) o autor seja creditado; (2) o link da licença seja incluído; (3) alterações sejam indicadas. Não há obrigação de compartilhar o modelo modificado sob a mesma licença (isso seria CC BY-SA, que não foi usado). A licença cobre o modelo 3D; não concede direitos sobre marcas de terceiros — por isso os modelos com marcas/logotipos reais foram descartados.

## Outras opções limpas verificadas (fora da folha para manter 1 autor por modelo)

Todas também são **CC BY 4.0**, **baixáveis** e **permitem lançamento comercial com crédito**:

| Modelo | Autor | Faces | Licença | Baixável? | Pode lançar comercialmente? | Exige crédito? | Observação |
|---|---|---:|---|---|---|---|---|---|
| [Generic Lowpoly Sedan](https://sketchfab.com/3d-models/generic-lowpoly-sedan-35f6ef7fc08c451eb714c3fc70f6a6e5) | [scailman](https://sketchfab.com/scailman) | 2.160 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sedã genérico com interior básico, OBJ+FBX, sem marca aparente. Mesmo autor do #01; por isso ficou fora da folha. |
| [Lowpoly Sports Car](https://sketchfab.com/3d-models/lowpoly-sports-car-0a52988e43ef406f8a073d7d89366406) | [TanishaBerry](https://sketchfab.com/TanishaBerry) | 2.596 | CC BY 4.0 | Sim | **Sim** | **Sim** | Cupê esportivo azul baseado em tutorial do CG Geek; sem marca aparente. Alternativa limpa ao #14. |
| [Low Poly Camper Van](https://sketchfab.com/3d-models/low-poly-camper-van-3265d91552794cc6a46bf2419fa9bfee) | [SwordSan](https://sketchfab.com/4nkush98) | 9.154 | CC BY 4.0 | Sim | **Sim** | **Sim** | Camper off-road blocky; sem marca aparente; visual simples. |
| [Low Poly Hatchback Car](https://sketchfab.com/3d-models/low-poly-hatchback-car-8c30fdd3abd2403c95aa406f7e509fc9) | [orkuncakilkaya](https://sketchfab.com/orkuncakilkaya) | 332 | CC BY 4.0 | Sim | **Sim** | **Sim** | Ultraleve (332 faces), mas muito simples e sem descrição. |
| [Sedan - Lowpoly](https://sketchfab.com/3d-models/sedan-lowpoly-1f6d3c2de43a4461b4a6096db1f03b7c) | [rkmorello](https://sketchfab.com/rkmorello) | 3.234 | CC BY 4.0 | Sim | **Sim** | **Sim** | **Alerta leve:** pequeno emblema circular genérico no porta-malas (ilegível); sedã anos 90 sem textura. |
| [Lowpoly Sedan](https://sketchfab.com/3d-models/lowpoly-sedan-521e6770bf40448582cc44bc72f18889) | [offshoreclipping](https://sketchfab.com/offshoreclipping) | 8.552 | CC BY 4.0 | Sim | **Sim** | **Sim** | Sem descrição e aparenta estar sem textura (branco); visual inacabado. |

## NÃO recomendados / descartados (alertas de marca, textura ou licença)

| Modelo | Autor | Faces | Licença | Baixável? | Pode lançar comercialmente? | Exige crédito? | Motivo do descarte |
|---|---|---:|---|---|---|---|---|---|
| [Low Poly Van](https://sketchfab.com/3d-models/low-poly-van-9d234835390345a79ccd0db6fd437261) | [Giallovero](https://sketchfab.com/Giallovero) | 2.762 | CC BY 4.0 | Sim | Licença permite, mas **NÃO recomendado** | Sim | **Logotipo VW visível na dianteira** (marca real). Risco de propriedade intelectual. |
| [Low Poly Muscle Car](https://sketchfab.com/3d-models/low-poly-muscle-car-7f176b84b7414aecb37b96074e4b129f) | [TheGermanCharizard](https://sketchfab.com/TheGermanCharizard) | 3.174 | CC BY 4.0 | Sim | Licença permite, mas **NÃO recomendado** | Sim | O autor declara que deveria "parecer um Ford" e que usou "logos de carros" da internet; tag `ford`. Risco de marca. |
| [Blue Sedan \| Stylized Low Poly](https://sketchfab.com/3d-models/blue-sedan-stylized-low-poly-a4c46087374a4a3e979092512f92c057) | [R3indeer](https://sketchfab.com/R3indeer) | 5.321 | CC BY 4.0 | Sim | Licença permite, mas **NÃO incluído (alerta)** | Sim | Tags `gaz`, `volga`; inspirado em sedã soviético real (sem logotipo da montadora visível, placa `2430 В`). Risco de trade dress. |
| [Classic European Car (Low-Poly)](https://sketchfab.com/3d-models/classic-european-car-low-poly-49f866a07391478393c669cd7aca5b6e) | [9Green](https://sketchfab.com/9Green) | 1.232 | CC BY 4.0 | Sim | Licença permite, mas **NÃO incluído (alerta)** | Sim | O autor declara inspiração nas marcas **Porsche e Lotus**. |
| [Hot Rod](https://sketchfab.com/3d-models/hot-rod-1dfb205169234a86999451aa7f3a7fbb) | [Yudha Mfr](https://sketchfab.com/yudhamfr) | 4.074 | CC BY 4.0 | Sim | Licença permite, mas **NÃO incluído (alerta)** | Sim | Descrição: "inspired by Ford 5-Window Coupe Hot Rod". |
| [Small Classic Rally Car](https://sketchfab.com/3d-models/small-classic-rally-car-7d7041a16cb94c3b81e764c888f4e6c7) | [eightismore](https://sketchfab.com/eightismore) | 4.214 | CC BY 4.0 | Sim | Licença permite, mas **NÃO incluído (alerta)** | Sim | Silhueta lembra um Mini clássico com adesivos de rali (marca não citada). |
| [2005 Sedan PSX Style - Han66st](https://sketchfab.com/3d-models/2005-sedan-psx-style-han66st-5d370d67172041dbae7d6f112255fdd9) | [Han66st](https://sketchfab.com/Han66st) | 724 | CC BY 4.0 | Sim | Licença permite, mas **NÃO recomendado** | Sim | Tags `honda`, `civic`; visual claramente baseado em Honda Civic real. |
| [Lowpoly Car](https://sketchfab.com/3d-models/lowpoly-car-22bbd79add4f423096d1d3e9ec0b0a61) | [Ömer Doruk](https://sketchfab.com/Chainsanity) | 8.253 | CC BY 4.0 | Sim | Licença permite, mas **NÃO recomendado** | Sim | Tag `tofas` (Tofaş, montadora real turca). |
| [Low-poly truck (car "Drifter")](https://sketchfab.com/3d-models/low-poly-truck-car-drifter-f3750246b6564607afbefc61cb1683b1) | [Ivan Norman](https://sketchfab.com/vanidza) | 15.892 | **CC BY-NC** (Attribution-NonCommercial) | Sim | **NÃO** — uso comercial proibido | Sim | Licença `by-nc`; `requirements`: "Author must be credited. No commercial use." Não pode ser usado em jogo lançado comercialmente. |

### Licenças e categorias excluídas na origem

- **CC BY-NC / CC BY-NC-SA / CC BY-NC-ND:** não permitem uso comercial → **NÃO recomendado** para jogo lançado comercialmente (exemplo verificado acima: `Low-poly truck (car "Drifter")`).
- **CC BY-ND:** não permite obras derivadas (e modelos precisam ser adaptados/integrados ao jogo) → **NÃO recomendado**.
- **CC BY-SA:** permite uso comercial, mas exige compartilhar a obra derivada na mesma licença (share-alike) — fora do escopo pedido (CC0/CC BY 4.0) → não incluído.
- **Pagos, não baixáveis, sem licença declarada ou com licença ambígua:** excluídos por `downloadable=true`, validação de `price`/`isDownloadable` e leitura do campo `license`.
- **Modelos CC0 encontrados:** apenas karts, carrinhos, props e peças de museu; nenhum carro low-poly comum utilizável no jogo. Nenhum foi incluído.

## Observações práticas para integrar no jogo

- A maioria dos arquivos vem em OBJ/FBX/glTF conforme o autor; será necessário converter para GLB, aplicar escala em metros, eixo Y para cima, frente para +Z e separar rodas/carros conforme o padrão do projeto (ver `AGENTS.md`).
- Os modelos **#07** (sem texturas) e **#13** (pixel/Blockbench) são os mais leves; **#08** e **#09** são os mais detalhados e os únicos acima de 10 mil faces.
- **#01** é um pack de cores do mesmo sedã; **#14** é a única viatura policial e o único item com alerta leve de emblema genérico.
- Antes de publicar o jogo, mantenha uma lista de créditos com os 14 (ou apenas os usados) no formato indicado acima e guarde os links e a data de download.
