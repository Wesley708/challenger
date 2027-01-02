# ollitei (Sketchfab) — modelos restantes para o jogo

**Gerado em:** 2027-01-02 01:46 UTC  
**Fonte:** Sketchfab Data API v3 (`https://api.sketchfab.com/v3`)  
**Perfil:** [sketchfab.com/ollitei](https://sketchfab.com/ollitei) — UID `3663f24e6e6345d381b326fdf6db3f0b`  
**Escopo:** todos os 31 modelos do usuário `ollitei`; o modelo já usado no jogo é **Fictional supercar - V12 Goblin** (`0a20e49ad5774d778567cb5c3f345786`, CC BY 4.0).

## Conclusão

> **NÃO HÁ NENHUM OUTRO CARRO ELEGÍVEL RESTANTE.**
>
> O perfil tem **31 modelos**. Apenas **1** tem download habilitado (`isDownloadable=true`): o próprio **Fictional supercar - V12 Goblin**, que já está no jogo e foi excluído. Os outros **30** retornam `isDownloadable=false` na API; nenhum é gratuito com licença CC0/CC BY 4.0.

| Resumo | Total |
|---|---:|
| Modelos no perfil | 31 |
| Modelos com `isDownloadable=true` | 1 (apenas o V12 Goblin) |
| Gratuitos + baixáveis + CC BY/CC0 | 1 (apenas o V12 Goblin) |
| Já no jogo (excluído) | 1 (V12 Goblin) |
| **Elegíveis restantes para adicionar** | **0** |
| Outros modelos (todos não elegíveis) | 30 |
| Veículos terrestres (inclui moto sci-fi e variação do Goblin) | 29 |
| Não veículos (capacete, botas/luvas) | 2 |
| Pagos / com preço na API | 7 |

### Verificação feita

- `GET /v3/models?user=ollitei` → campo `user.uid=3663f24e6e6345d381b326fdf6db3f0b`; `GET /v3/users/3663f24e6e6345d381b326fdf6db3f0b` → username `ollitei`, `modelCount=31`.
- `GET /v3/models?user=ollitei&count=24` → 2 páginas (24 + 7 = **31 UIDs únicos**).
- `GET /v3/search?type=models&user=ollitei&downloadable=true` → **1 resultado**: V12 Goblin (`0a20e49ad5774d778567cb5c3f345786`).
- `GET /v3/models/{uid}` para os **31** modelos → somente o Goblin tem `isDownloadable=true`.
- Nenhum GLB foi baixado (download exige login). Thumbnails 720 não foram baixadas e folhas de contato não foram geradas porque **não há elegíveis além do Goblin**, conforme o critério.

### Quebra por licença

| Licença retornada pela API | Quantidade | Observação |
|---|---:|---|
| CC Attribution (CC BY 4.0) | 1 | Apenas o V12 Goblin; baixável, mas já está no jogo |
| Standard | 4 | Itens pagos, `isDownloadable=false`; não são CC0/CC BY |
| Editorial | 3 | Licença restrita a contexto jornalístico/de interesse público; incompatível com jogo comercial; `isDownloadable=false` |
| Nenhuma / sem licença informada | 23 | Todos os direitos reservados por padrão; `isDownloadable=false` |
| **Total** | **31** | |

### Quebra por origem/projeto

| Origem indicada nas descrições | Quantidade |
|---|---:|
| Asphalt Xtreme (Gameloft) | 13 |
| Detonation Racing (Electric Square) | 7 |
| Projeto autoral (vendido na Sketchfab) | 7 |
| Projeto autoral | 1 |
| Projeto autoral (cena com asset de terceiro) | 1 |
| Projeto autoral / TrackMania 2 (Steam Workshop) | 1 |
| Wreckfest (Bugbear Entertainment) | 1 |

## Tabela geral — todos os 31 modelos do ollitei

**Legenda de status:** `JÁ NO JOGO — excluído` = único baixável/CC BY, porém já utilizado; `NÃO ELEGÍVEL` = não atende aos critérios (licença/download/preço/marca/IP). **Nenhuma linha tem status "ELEGÍVEL RESTANTE".**

| # | Modelo (link Sketchfab) | UID | Faces | Licença | `isDownloadable` | Preço (API) | Status / elegível? |
|---:|---|---|---:|---|---|---|---|
| 1 | [GMC Sierra 2500HD](https://sketchfab.com/3d-models/gmc-sierra-2500hd-51269ebb4fba46b88b3eca60b8b26219) | `51269ebb4fba46b88b3eca60b8b26219` | 23.558 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 2 | [1963 Chevrolet C10](https://sketchfab.com/3d-models/1963-chevrolet-c10-b43fa48e9ec64fd2bbbf728fa57b385c) | `b43fa48e9ec64fd2bbbf728fa57b385c` | 73.743 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 3 | ["PHANTOM" fictional hypercar - DETONATION RACING](https://sketchfab.com/3d-models/phantom-fictional-hypercar-detonation-racing-5e6aa6df1db848699f02206e199ad1bc) | `5e6aa6df1db848699f02206e199ad1bc` | 88.749 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 4 | [Equus Bass 770 air drop!](https://sketchfab.com/3d-models/equus-bass-770-air-drop-c61e1f6b3869422c891388da609e04aa) | `c61e1f6b3869422c891388da609e04aa` | 69.977 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 5 | ["HOODLUM" fictional SUV - DETONATION RACING](https://sketchfab.com/3d-models/hoodlum-fictional-suv-detonation-racing-f179aa0e05614cf1916d9b21b2665f5e) | `f179aa0e05614cf1916d9b21b2665f5e` | 150.074 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 6 | [Streamside AR8](https://sketchfab.com/3d-models/streamside-ar8-f4c11979ccbb48619c08a692050029a2) | `f4c11979ccbb48619c08a692050029a2` | 95.283 | Standard | false | Pago — price=6900 (API) | NÃO ELEGÍVEL |
| 7 | ["KAOS" fictional drift car - DETONATION RACING](https://sketchfab.com/3d-models/kaos-fictional-drift-car-detonation-racing-18873f1c250343afb2f15e3e6021c244) | `18873f1c250343afb2f15e3e6021c244` | 78.761 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 8 | [Hummer H1 monster truck](https://sketchfab.com/3d-models/hummer-h1-monster-truck-54ec515cf2d345e999b5ac3c0ada7ff9) | `54ec515cf2d345e999b5ac3c0ada7ff9` | 48.378 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 9 | [Fullface Motorsports Racing Helmet](https://sketchfab.com/3d-models/fullface-motorsports-racing-helmet-73f7b7722a08499b8522684f5eda7bab) | `73f7b7722a08499b8522684f5eda7bab` | 152.038 | Standard | false | Pago — price=1600 (API) | NÃO ELEGÍVEL |
| 10 | [Mini All4Racing X-Raid](https://sketchfab.com/3d-models/mini-all4racing-x-raid-1b9d91ca69ae46b880ccbedbeab6bc17) | `1b9d91ca69ae46b880ccbedbeab6bc17` | 40.471 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 11 | [Porsche Macan](https://sketchfab.com/3d-models/porsche-macan-a22cb931acf34510a7e88074532b6720) | `a22cb931acf34510a7e88074532b6720` | 49.580 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 12 | [Chevrolet 3100 monster pickup](https://sketchfab.com/3d-models/chevrolet-3100-monster-pickup-e1e08c1bbb96457c9560a52a4f5ecf0a) | `e1e08c1bbb96457c9560a52a4f5ecf0a` | 44.816 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 13 | [Citroën 12CV](https://sketchfab.com/3d-models/citroen-12cv-feb8fa43578045ff827c492f7c67f350) | `feb8fa43578045ff827c492f7c67f350` | 132.054 | Editorial | false | Pago — price=6900 (API) | NÃO ELEGÍVEL |
| 14 | [BMW X6](https://sketchfab.com/3d-models/bmw-x6-3316ab5350cb41a68953ef4e6896b2fd) | `3316ab5350cb41a68953ef4e6896b2fd` | 40.657 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 15 | [Borchia V8 - fictional grand tourer sports car](https://sketchfab.com/3d-models/borchia-v8-fictional-grand-tourer-sports-car-251c700d13954e1896222f7584ef624d) | `251c700d13954e1896222f7584ef624d` | 167.079 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 16 | ["RUFFIAN" fictional truck - DETONATION RACING](https://sketchfab.com/3d-models/ruffian-fictional-truck-detonation-racing-7217db7ce1ae4f32af48678d5248353b) | `7217db7ce1ae4f32af48678d5248353b` | 87.092 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 17 | ["Lynx RAIDER" off-road hot rod](https://sketchfab.com/3d-models/lynx-raider-off-road-hot-rod-01988132ab554c708d5e32a9361865fd) | `01988132ab554c708d5e32a9361865fd` | 20.055 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 18 | ["2085 Restomod" JetVette](https://sketchfab.com/3d-models/2085-restomod-jetvette-f8d3c7506f3545108dcf7f6c170e19e1) | `f8d3c7506f3545108dcf7f6c170e19e1` | 244.322 | Editorial | false | Pago — price=14900 (API) | NÃO ELEGÍVEL |
| 19 | [Mini John Cooper Works](https://sketchfab.com/3d-models/mini-john-cooper-works-9cb45037aa994311865651a5856bf8d7) | `9cb45037aa994311865651a5856bf8d7` | 36.940 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 20 | ["VANDAL" fictional SUV - DETONATION RACING](https://sketchfab.com/3d-models/vandal-fictional-suv-detonation-racing-addd0c10d83e4d5ea7defece8c202366) | `addd0c10d83e4d5ea7defece8c202366` | 105.742 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 21 | [Women's black leather boots & gloves](https://sketchfab.com/3d-models/womens-black-leather-boots-gloves-13254883516a4967bd408629210114b7) | `13254883516a4967bd408629210114b7` | 426.152 | Standard | false | Pago — price=600 (API) | NÃO ELEGÍVEL |
| 22 | [Scifi Motorcycle "G20 Prototype"](https://sketchfab.com/3d-models/scifi-motorcycle-g20-prototype-2629f13887c94c64ab419a69826825f4) | `2629f13887c94c64ab419a69826825f4` | 175.363 | Standard | false | Pago — price=6900 (API) | NÃO ELEGÍVEL |
| 23 | [Mitsubishi Lancer Evo X](https://sketchfab.com/3d-models/mitsubishi-lancer-evo-x-f1ca1d720433485a9cceb8b15a2a9244) | `f1ca1d720433485a9cceb8b15a2a9244` | 36.752 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 24 | [Goblin V12 Trackmania2](https://sketchfab.com/3d-models/goblin-v12-trackmania2-b6327eaee2694d5a89e26fbaff66bc9d) | `b6327eaee2694d5a89e26fbaff66bc9d` | 69.234 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 25 | ["SPECTRE" fictional supercar - DETONATION RACING](https://sketchfab.com/3d-models/spectre-fictional-supercar-detonation-racing-dde3a6e86fa14b63bd78fa2d830cd25a) | `dde3a6e86fa14b63bd78fa2d830cd25a` | 340.182 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 26 | ["American 01" - Bugbear's Wreckfest](https://sketchfab.com/3d-models/american-01-bugbears-wreckfest-bc4258abfdab47dba228b4bddcf9260b) | `bc4258abfdab47dba228b4bddcf9260b` | 125.708 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 27 | [Mercedes-Benz C63 AMG Touring Car 2016](https://sketchfab.com/3d-models/mercedes-benz-c63-amg-touring-car-2016-ee59a632b09042db8d38f9364acb13ff) | `ee59a632b09042db8d38f9364acb13ff` | 31.777 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 28 | [C7 Corvette rally car](https://sketchfab.com/3d-models/c7-corvette-rally-car-0244735e425a4625bfa4d83267e7827a) | `0244735e425a4625bfa4d83267e7827a` | 33.632 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 29 | ["VORTEX" fictional drift car - DETONATION RACING](https://sketchfab.com/3d-models/vortex-fictional-drift-car-detonation-racing-4b23e929638247289e3ea8055fa2e1fe) | `4b23e929638247289e3ea8055fa2e1fe` | 294.397 | Nenhuma / sem licença informada | false | Gratuito | NÃO ELEGÍVEL |
| 30 | [Borchia V8 VC](https://sketchfab.com/3d-models/borchia-v8-vc-cd4ffabca37840cfa49f3d8f6742e448) | `cd4ffabca37840cfa49f3d8f6742e448` | 135.257 | Editorial | false | Pago — price=9900 (API) | NÃO ELEGÍVEL |
| 31 | [Fictional supercar - V12 Goblin](https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786) | `0a20e49ad5774d778567cb5c3f345786` | 86.623 | CC Attribution | **true** | Gratuito | **JÁ NO JOGO — EXCLUÍDO** |

> **Preço:** `price` é o inteiro bruto da API da Sketchfab (a plataforma normalmente trabalha em centavos de USD; ex.: `6900` costuma corresponder a US$ 69,00 — confirme no checkout). Valores apenas para referência; não foi feita nenhuma compra. Todos os 7 modelos pagos também retornam `isDownloadable=false` para acesso público.

## Fichas detalhadas (descrição, alerta legal, login e motivos de descarte)

### 1) Já no jogo — excluído (1 modelo)

#### 31. Fictional supercar - V12 Goblin

- **Link:** https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786
- **UID:** `0a20e49ad5774d778567cb5c3f345786`  |  **Publicado:** 2016-08-10  |  **Faces:** 86.623  |  **Vértices:** 46.836
- **Tipo:** Supercarro fictício (V12 Goblin)  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (fictício)
- **Licença:** CC Attribution — Author must be credited. Commercial use is allowed. (http://creativecommons.org/licenses/by/4.0/)
- **Download:** `isDownloadable=true`  |  **Preço:** Gratuito  |  **Status:** **JÁ NO JOGO — excluído**
- **Thumbnail 720:** https://media.sketchfab.com/models/0a20e49ad5774d778567cb5c3f345786/thumbnails/c20ff186b33541baa7e57f7024086c9e/bfbd0da7eab144d0a5ae8eb549edc487.jpeg
- **Resumo (pt-BR):** Supercarro fictício V12 Goblin, projeto de 2012 com exterior único e sem interior; é o modelo do ollitei já usado no jogo.
- **Descrição original (API):** A fictional car design project created some time in 2012. Unique exterior. No interior.  Check out the annotations for more information about the design process.  This car was also featured at seriouswheels.com: http://www.seriouswheels.com/cars/2013/top-2013-V12-Goblin-Concept-by-Olli-Teittinen.html
- **Alerta legal:** CC BY 4.0 (Creative Commons Attribution): uso comercial permitido com atribuição ao autor (ollitei / Olli Teittinen, conforme links das descrições), link da fonte e da licença, e indicação de alterações. JÁ ESTÁ NO JOGO, portanto foi excluído da lista de novos.
- **Requisito de login Sketchfab:** Download gratuito habilitado (isDownloadable=true), mas exige conta Sketchfab logada e aceite da licença/atribuição; nenhum GLB foi baixado nesta pesquisa.
- **Motivo(s) de descarte:** Já está no jogo (excluído por instrução)
- **Tags:** goblin, automotive, supercar, fictional, v12, 3dsmax, vehicle, design, car, free

### 2) Não elegíveis — pagos, com licença Standard/Editorial e sem download (7 modelos)

Nenhum destes é CC0/CC BY 4.0, nenhum é gratuito e todos retornam `isDownloadable=false` na API. Os de licença **Editorial** têm restrição que inviabiliza jogo comercial; os **Standard** não atendem ao critério de licença aberta e dependem de compra.

#### 6. Streamside AR8

- **Link:** https://sketchfab.com/3d-models/streamside-ar8-f4c11979ccbb48619c08a692050029a2
- **UID:** `f4c11979ccbb48619c08a692050029a2`  |  **Publicado:** 2015-01-12  |  **Faces:** 95.283  |  **Vértices:** 68.991
- **Tipo:** Carro de corrida fictício vintage ("Streamside AR8")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (fictício)
- **Licença:** Standard — Under basic restrictions, use worldwide, on all types of media, commercially or not, and in all types of derivative works (https://sketchfab.com/licenses)
- **Download:** `isDownloadable=false`  |  **Preço:** Pago — price=6900 (API)  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/f4c11979ccbb48619c08a692050029a2/thumbnails/1efe06bc440e40f2b1369da9c8b9aabd/b0d674ac77ea4f6f8e78a53e0a9eccea.jpeg
- **Resumo (pt-BR):** Automóvel fictício com motor radial, inspirado em carros de corrida dos anos 1930; tem exterior, motor e interior modelados.
- **Descrição original (API):** A radial-engined fictional automobile inspired by race cars of the 1930's. Now with new materials and textures all included in the uploaded package. Features a custom engine bay and interior.  A collection of main inspiration photos can be found at: https://imgur.com/O3pf2x8
- **Alerta legal:** Licença Standard (não é CC0 nem CC BY 4.0) e item pago (price=6900 na API). A API retorna isDownloadable=false; obter o arquivo dependeria de compra/login e o uso seria regido pela licença Standard da Sketchfab, não pelos critérios CC0/CC BY 4.0.
- **Requisito de login Sketchfab:** Não há download gratuito; se o item ainda estiver à venda, exigiria conta Sketchfab + compra.
- **Motivo(s) de descarte:** isDownloadable=false (download não habilitado; item pago); Licença Standard (não é CC0 nem CC BY 4.0); Pago (price=6900; não gratuito)
- **Tags:** vintage, engine, radial, streamside, fictional, car, race

#### 9. Fullface Motorsports Racing Helmet

- **Link:** https://sketchfab.com/3d-models/fullface-motorsports-racing-helmet-73f7b7722a08499b8522684f5eda7bab
- **UID:** `73f7b7722a08499b8522684f5eda7bab`  |  **Publicado:** 2020-07-13  |  **Faces:** 152.038  |  **Vértices:** 78.855
- **Tipo:** Capacete de corrida full-face (acessório; não é veículo)  |  **Veículo terrestre?** Não  |  **Marca real?** Não — Nenhuma marca real declarada
- **Licença:** Standard — Under basic restrictions, use worldwide, on all types of media, commercially or not, and in all types of derivative works (https://sketchfab.com/licenses)
- **Download:** `isDownloadable=false`  |  **Preço:** Pago — price=1600 (API)  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/73f7b7722a08499b8522684f5eda7bab/thumbnails/c74d6f91339d490fa9e946bc30d9487e/02f495498df94306814fe03397292475.jpeg
- **Resumo (pt-BR):** Capacete automotivo full-face de carbono, com variantes de cor, voltado a motociclistas; não é veículo.
- **Descrição original (API):** Additional renders (iray) of this helmet can be found at https://imgur.com/a/VzcoBaM  Modelled in 3dsMax mostly in quads and tessellates nicely for higher quality reflections (the red one in the scene for an example of that). Shading does not completely rely on normal maps, looks good without. Normal maps are DirectX. Surface maps baked in Substance Painter. Textures are in 2048x2048.
- **Alerta legal:** Não é veículo terrestre (é acessório). Licença Standard (não CC0/CC BY 4.0), pago (price=1600) e isDownloadable=false na API.
- **Requisito de login Sketchfab:** Não há download gratuito; se o item ainda estiver à venda, exigiria conta Sketchfab + compra.
- **Motivo(s) de descarte:** Não é veículo (acessório/capacete); isDownloadable=false; Licença Standard (não é CC0 nem CC BY 4.0); Pago (price=1600; não gratuito)
- **Tags:** rally, motorcycle, rider, carbon, safety, motorsports, motorist, motogp, madewithsubstance, fullface, helmet, racing, race

#### 13. Citroën 12CV

- **Link:** https://sketchfab.com/3d-models/citroen-12cv-feb8fa43578045ff827c492f7c67f350
- **UID:** `feb8fa43578045ff827c492f7c67f350`  |  **Publicado:** 2016-07-23  |  **Faces:** 132.054  |  **Vértices:** 85.872
- **Tipo:** Hot rod / restomod (Citroën 12CV)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Citroën (marca real)
- **Licença:** Editorial — Use only in connection with events that are newsworthy or of public interest (https://sketchfab.com/licenses)
- **Download:** `isDownloadable=false`  |  **Preço:** Pago — price=6900 (API)  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/feb8fa43578045ff827c492f7c67f350/thumbnails/5a59bf0b83d14402b5016023ef15f288/b80ca54501ca44d68cecc2870a048874.jpeg
- **Resumo (pt-BR):** Hot rod baseado no Citroën 2CV, com motor V12, interior completo e suspensão detalhada; inspirado em desenho de Gary Campesi.
- **Descrição original (API):** Personal project inspired on a drawing based on the Citroën 2CV by Gary Campesi. http://fav.me/d76eob9  April 3rd edit: Now flying a livery with wear and tear on it.  Instead of only two cylinders, this custom hot rod features a full twelve cylinder engine block, full interior and high detail suspension. Skinned version to animate the suspension is also available on request (not physically realistic but plausible).  And here is a t-shirt design I created based on this car: http://fav.me/dbrv3pr
- **Alerta legal:** Licença Editorial: permite uso apenas vinculado a eventos jornalísticos ou de interesse público — não serve para jogo comercial. Pago (price=6900), isDownloadable=false, marca real Citroën e inspirado em desenho de terceiro (Gary Campesi).
- **Requisito de login Sketchfab:** API retorna isDownloadable=false; não há download gratuito. Compra/login não removem a restrição Editorial.
- **Motivo(s) de descarte:** Licença Editorial (restrita a contexto jornalístico/de interesse público); isDownloadable=false; Pago (price=6900; não gratuito); Marca real Citroën; Inspirado em desenho de terceiro (Gary Campesi)
- **Tags:** citroen, custom, rod, hot, 2cv, v12, 12cv, car

#### 18. "2085 Restomod" JetVette

- **Link:** https://sketchfab.com/3d-models/2085-restomod-jetvette-f8d3c7506f3545108dcf7f6c170e19e1
- **UID:** `f8d3c7506f3545108dcf7f6c170e19e1`  |  **Publicado:** 2018-11-30  |  **Faces:** 244.322  |  **Vértices:** 136.194
- **Tipo:** Restomod futurista ("2085 Restomod" JetVette)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Referência à Chevrolet/Corvette (tags e nome "JetVette")
- **Licença:** Editorial — Use only in connection with events that are newsworthy or of public interest (https://sketchfab.com/licenses)
- **Download:** `isDownloadable=false`  |  **Preço:** Pago — price=14900 (API)  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/f8d3c7506f3545108dcf7f6c170e19e1/thumbnails/800b369850c54c57997e96026b27964c/377c2a894a204146a6fb0a89f056dd11.jpeg
- **Resumo (pt-BR):** Restomod futurista estilo Corvette com portas asa-de-gaivota, grande projeto pessoal do autor; linguagem visual Chevrolet/Corvette.
- **Descrição original (API):** "In a time when personal vehicles are no longer the norm and most means of transportation have both been automated and taken airborne, causing the streets and old highways being left empty and unused... There are still those who have an affinity to the aesthetics and technology from the turn of the millennium. To times when vehicles still relied to the dialogue between rubber and asphalt. When cars were still maneuvered by a human being... a driver."  This has been my largest personal project so far and a lot of thought have been put into having it appear technically somewhat plausible and as cool as possible. I worked on this one little by little over a rather long period of time and it turned out to become a bit of a strange mix of modern and future  technology with styling not only from 2010's but from the 70's and 80's as well. It has been built to be game-ready, meaning that a great effort was put into having the geometry and textures as efficient as possible but without sacrificing visual fidelity.
- **Alerta legal:** Licença Editorial (apenas eventos jornalísticos/de interesse público) — incompatível com jogo comercial. Pago (price=14900) e isDownloadable=false na API atual. Há referências de marca real (tags Chevrolet/Corvette e nome "JetVette"). A API registra downloadCount histórico 1422, mas o estado atual não permite download.
- **Requisito de login Sketchfab:** API atual: isDownloadable=false; não há download gratuito. Compra/login não removem a restrição Editorial.
- **Motivo(s) de descarte:** Licença Editorial (restrita a contexto jornalístico/de interesse público); isDownloadable=false (estado atual da API); Pago (price=14900; não gratuito); Referências de marca real (Chevrolet/Corvette; nome "JetVette")
- **Tags:** chevrolet, corvette, automotive, supercar, jet, streamside, fictional, gullwing, sports-car, ollitei, widebody, clearcoat, substance, 3dsmax, vehicle, racing, car, jetvette

#### 21. Women's black leather boots & gloves

- **Link:** https://sketchfab.com/3d-models/womens-black-leather-boots-gloves-13254883516a4967bd408629210114b7
- **UID:** `13254883516a4967bd408629210114b7`  |  **Publicado:** 2023-01-11  |  **Faces:** 426.152  |  **Vértices:** 217.552
- **Tipo:** Botas e luvas de couro femininas (vestuário/acessório; não é veículo)  |  **Veículo terrestre?** Não  |  **Marca real?** Não — Nenhuma marca real declarada
- **Licença:** Standard — Under basic restrictions, use worldwide, on all types of media, commercially or not, and in all types of derivative works (https://sketchfab.com/licenses)
- **Download:** `isDownloadable=false`  |  **Preço:** Pago — price=600 (API)  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/13254883516a4967bd408629210114b7/thumbnails/ab7a7b17d6274954bc1084d76973cab6/d7c9f7b0456743dd905efd2b243de21e.jpeg
- **Resumo (pt-BR):** Botas e luvas femininas de couro preto com detalhes metálicos, criadas para um render pessoal; não é veículo.
- **Descrição original (API):** These accessories were created for a render as a personal project: https://www.artstation.com/artwork/Vyw19P The helmet is a quick modification of this one: https://skfb.ly/6TN6n (This "lite" helmet is also included in the download of the full helmet.)  Modeled in quads so they tessellate nicely for a smooth look as seen here. Not specifically modeled as game ready but the geometry is not super dense either. No insides. All items have UVs.   The download includes: + this Sketchfab scene (tessellated geometry) + all items arranged onto a character A-pose (character model not included) + .max file that has this scene as well as the A-pose + all textures you see here (metal-rough)
- **Alerta legal:** Não é veículo (vestuário/acessório). Licença Standard (não CC0/CC BY 4.0), pago (price=600) e isDownloadable=false na API.
- **Requisito de login Sketchfab:** Não há download gratuito; se o item ainda estiver à venda, exigiria conta Sketchfab + compra.
- **Motivo(s) de descarte:** Não é veículo (vestuário/acessório); isDownloadable=false; Licença Standard (não é CC0 nem CC BY 4.0); Pago (price=600; não gratuito)
- **Tags:** leather, motorcycle, boots, metal, Women's, motorist, gloves, ladies, rocknroll, rock

#### 22. Scifi Motorcycle "G20 Prototype"

- **Link:** https://sketchfab.com/3d-models/scifi-motorcycle-g20-prototype-2629f13887c94c64ab419a69826825f4
- **UID:** `2629f13887c94c64ab419a69826825f4`  |  **Publicado:** 2020-06-11  |  **Faces:** 175.363  |  **Vértices:** 98.621
- **Tipo:** Moto sci-fi fictícia ("G20 Prototype")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (fictícia)
- **Licença:** Standard — Under basic restrictions, use worldwide, on all types of media, commercially or not, and in all types of derivative works (https://sketchfab.com/licenses)
- **Download:** `isDownloadable=false`  |  **Preço:** Pago — price=6900 (API)  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/2629f13887c94c64ab419a69826825f4/thumbnails/e92fab7693384fd983e037afbc4f22fa/31860c3ce25747449d633f06be3b8617.jpeg
- **Resumo (pt-BR):** Motocicleta sci-fi com trem de força eletromagnético, baseada em desenho-conceito do amigo Gavin Manners.
- **Descrição original (API):** A sci-fi motorcycle with a strange electro-magnetic drivetrain. Based on a concept drawing https://imgur.com/nA6gNS2 by a friend of mine https://www.artstation.com/gavinmanners.  Created using 3dsMax and Substance 3D Painter. Most of the components have normal maps baked into them but the bodywork has a normal map only for the flakes and the carbon fiber effect.
- **Alerta legal:** Veículo fictício, mas pago (price=6900), com licença Standard (não CC0/CC BY 4.0) e isDownloadable=false na API. Baseado em desenho-conceito de terceiro (Gavin Manners), o que pode exigir autorização adicional.
- **Requisito de login Sketchfab:** Não há download gratuito; se ainda estiver à venda, exigiria conta Sketchfab + compra.
- **Motivo(s) de descarte:** isDownloadable=false (item pago); Licença Standard (não é CC0 nem CC BY 4.0); Pago (price=6900; não gratuito); Baseado em concept art de terceiro (Gavin Manners)
- **Tags:** bike, motorbike, moto, motorcycle, unique, original, Game-ready, fictional, ollitei, madewithsubstance, clearcoat, vehicle, sci-fi, discordmotorcyclechallenge

#### 30. Borchia V8 VC

- **Link:** https://sketchfab.com/3d-models/borchia-v8-vc-cd4ffabca37840cfa49f3d8f6742e448
- **UID:** `cd4ffabca37840cfa49f3d8f6742e448`  |  **Publicado:** 2016-02-14  |  **Faces:** 135.257  |  **Vértices:** 81.086
- **Tipo:** Esportivo fictício (Borchia V8 VC)  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (fictício)
- **Licença:** Editorial — Use only in connection with events that are newsworthy or of public interest (https://sketchfab.com/licenses)
- **Download:** `isDownloadable=false`  |  **Preço:** Pago — price=9900 (API)  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/cd4ffabca37840cfa49f3d8f6742e448/thumbnails/b7e79d9336484c4b8b549371e26398ef/d3976c48e73148bf97d4206212bd178f.jpeg
- **Resumo (pt-BR):** Esportivo fictício Borchia V8 com exterior e interior completos, inspirado em esboço de Matteo Pandolfi; renders feitos em Unreal Engine 4.
- **Descrição original (API):** Fictional sports car model inspired by a sketch drawing http://fav.me/d4exrde by Matteo Pandolfi. Includes a full exterior and a full interior.  Originally rendered in Unreal Engine 4 as my introduction to UE4. You can find the UE4 renders featured at Seriouswheels.com: http://www.seriouswheels.com/cars/2015/top-2015-Borchia-V8-VC-by-Olli-Teittinen.html  my dA gallery: http://ollite20.deviantart.com .
- **Alerta legal:** Licença Editorial (apenas eventos jornalísticos/de interesse público) — incompatível com jogo comercial; pago (price=9900) e isDownloadable=false na API. Inspirado em esboço de terceiro (Matteo Pandolfi).
- **Requisito de login Sketchfab:** API retorna isDownloadable=false; não há download gratuito. Compra/login não removem a restrição Editorial.
- **Motivo(s) de descarte:** Licença Editorial (restrita a contexto jornalístico/de interesse público); isDownloadable=false; Pago (price=9900; não gratuito); Inspirado em esboço de terceiro (Matteo Pandolfi)
- **Tags:** supercar, v8, UE4, borchia, ollitei, vc, olli, teittinen, car

### 3) Não elegíveis — sem licença informada e sem download (23 modelos)

Todos retornam `isDownloadable=false` e `license={}` (sem licença = todos os direitos reservados). A maioria foi produzida para jogos de terceiros (Asphalt Xtreme/Gameloft, Detonation Racing/Electric Square, Wreckfest/Bugbear), com marcas reais ou assets de terceiros; os projetos autorais também não têm licença nem download.

#### 1. GMC Sierra 2500HD

- **Link:** https://sketchfab.com/3d-models/gmc-sierra-2500hd-51269ebb4fba46b88b3eca60b8b26219
- **UID:** `51269ebb4fba46b88b3eca60b8b26219`  |  **Publicado:** 2017-10-06  |  **Faces:** 23.558  |  **Vértices:** 24.634
- **Tipo:** Picape (GMC Sierra 2500HD)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — GMC (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/51269ebb4fba46b88b3eca60b8b26219/thumbnails/061b491eccb94a15b9af397f222247a9/3fe9f0f0b0e24cd683506f3d601ec46f.jpeg
- **Resumo (pt-BR):** Picape GMC Sierra 2500HD com pintura de dinossauro, criada para a 6ª atualização de Asphalt Xtreme.
- **Descrição original (API):** A hefty GMC truck in a glorious dinosaur skin livery!  Created for Asphalt Xtreme's 6th update,
- **Alerta legal:** Sem licença e sem download: não há autorização de uso. Modelo de marca real (GMC) e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real GMC; IP de Asphalt Xtreme/Gameloft
- **Tags:** truck, videogames, pickup, madrid, xtreme, Sierra, gmc, gameloft, asphalt, car

#### 2. 1963 Chevrolet C10

- **Link:** https://sketchfab.com/3d-models/1963-chevrolet-c10-b43fa48e9ec64fd2bbbf728fa57b385c
- **UID:** `b43fa48e9ec64fd2bbbf728fa57b385c`  |  **Publicado:** 2018-01-04  |  **Faces:** 73.743  |  **Vértices:** 44.877
- **Tipo:** Picape clássica off-road (Chevrolet C10 1963)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Chevrolet (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/b43fa48e9ec64fd2bbbf728fa57b385c/thumbnails/a981f76fc14a48e0b1bc5f68d5e99433/cdbad5f04a2f439baff0d0de42183005.jpeg
- **Resumo (pt-BR):** Chevrolet C10 1963 com modificações off-road, criada para Asphalt Xtreme; a cena inclui pedra/texturas de Yughues (terceiro).
- **Descrição original (API):** A cool vintage Chevy truck with offroad modifications, created for Asphalt Xtreme!    The amazing rock model & textures in this scene is by Yughues at deviantart http://fav.me/dbkgnmj
- **Alerta legal:** Sem licença e sem download. Marca real Chevrolet, criado para Asphalt Xtreme/Gameloft e contém asset de terceiro (pedra/texturas de Yughues) na cena.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Chevrolet; IP de Asphalt Xtreme/Gameloft; Asset de terceiro na cena (Yughues)
- **Tags:** truck, videogame, chevrolet, pickup, c10, offroad, xtreme, asphalt, clearcoat, car

#### 3. "PHANTOM" fictional hypercar - DETONATION RACING

- **Link:** https://sketchfab.com/3d-models/phantom-fictional-hypercar-detonation-racing-5e6aa6df1db848699f02206e199ad1bc
- **UID:** `5e6aa6df1db848699f02206e199ad1bc`  |  **Publicado:** 2022-02-25  |  **Faces:** 88.749  |  **Vértices:** 53.510
- **Tipo:** Hipercarro elétrico fictício ("PHANTOM")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (marca fictícia do jogo)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/5e6aa6df1db848699f02206e199ad1bc/thumbnails/9af253a33ad94b25a9eb50534e49ceca/6eb101f3635e489092eba113e920ef81.jpeg
- **Resumo (pt-BR):** Hipercarro elétrico fictício de uma marca fictícia, criado para o jogo de corrida Detonation Racing (Electric Square, Brighton, Reino Unido).
- **Descrição original (API):** A fictional EV hypercar for an equally fictional car brand. High quality renders can be seen on my Artstation page at https://www.artstation.com/artwork/DANWX0  Created for the action racing game "DETONATION RACING" developed by Electric Square in Brighton, UK.
- **Alerta legal:** Sem licença e sem download. Veículo criado para Detonation Racing (Electric Square): design e jogo são IP do estúdio/produtora; exigiria autorização expressa.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Detonation Racing/Electric Square
- **Tags:** automotive, supercar, ev, hypercar, fictional, car

#### 4. Equus Bass 770 air drop!

- **Link:** https://sketchfab.com/3d-models/equus-bass-770-air-drop-c61e1f6b3869422c891388da609e04aa
- **UID:** `c61e1f6b3869422c891388da609e04aa`  |  **Publicado:** 2017-06-28  |  **Faces:** 69.977  |  **Vértices:** 42.039
- **Tipo:** Muscle car (Equus Bass 770)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Equus (marca real; Bass 770)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/c61e1f6b3869422c891388da609e04aa/thumbnails/b26c3eb86ef546c682cc71d8bfd0c5d0/beb72fb6970f42c996c777375c5d5afa.jpeg
- **Resumo (pt-BR):** Equus Bass 770 em cena com paraquedas e fundo de Canberra; criado para a 5ª atualização de Asphalt Xtreme.
- **Descrição original (API):** A car created for Asphalt Xtreme’s 5th update! Thought I’d create a scene around this one, inspired by the easy word plays drawn from the car’s name. The background is a photo planet I shot in 2010 in Canberra, Australia and you can find it (among my other photo planets around the world) in my deviantart gallery: http://fav.me/d2u9671 and in the public photo album on facebook: https://www.facebook.com/olli.teittinen/media_set?set=a.10154166115669055.1073741833.702949054&type=3  The lod1 of the car asset itself is 26k uv vertices with 25 draw calls.
- **Alerta legal:** Sem licença e sem download. Marca real Equus (Bass 770) e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Equus (Bass 770); IP de Asphalt Xtreme/Gameloft
- **Tags:** videogame, muscle, australia, bass, offroad, 770, drop, parachute, Canberra, xtreme, asphalt, ollitei, equus, air, car

#### 5. "HOODLUM" fictional SUV - DETONATION RACING

- **Link:** https://sketchfab.com/3d-models/hoodlum-fictional-suv-detonation-racing-f179aa0e05614cf1916d9b21b2665f5e
- **UID:** `f179aa0e05614cf1916d9b21b2665f5e`  |  **Publicado:** 2022-03-02  |  **Faces:** 150.074  |  **Vértices:** 85.396
- **Tipo:** SUV fictício ("HOODLUM")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (marca fictícia NWE)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/f179aa0e05614cf1916d9b21b2665f5e/thumbnails/738778051fdf4f59bc94e4efb7636154/e6e2fbd9c20744d2906faf272aec988e.jpeg
- **Resumo (pt-BR):** SUV grande e pesado da marca fictícia NWE, com livery de recompensa, criado para Detonation Racing.
- **Descrição original (API):** The "HOODLUM" is the large and heavy type of the fictional car brand "NWE". This top level livery is awarded to the player for destroying a certain number of opponents. High quality renders can be seen at https://www.artstation.com/artwork/6bRPk6  Created for the action racing game "DETONATION RACING", developed by Electric Square in Brighton, UK.
- **Alerta legal:** Sem licença e sem download. Veículo da marca fictícia NWE criado para Detonation Racing (Electric Square); design e jogo são IP do estúdio/produtora.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Detonation Racing/Electric Square
- **Tags:** games, suv, automotive, fictional, racing, car, detonationr

#### 7. "KAOS" fictional drift car - DETONATION RACING

- **Link:** https://sketchfab.com/3d-models/kaos-fictional-drift-car-detonation-racing-18873f1c250343afb2f15e3e6021c244
- **UID:** `18873f1c250343afb2f15e3e6021c244`  |  **Publicado:** 2022-03-09  |  **Faces:** 78.761  |  **Vértices:** 46.923
- **Tipo:** Carro de drift fictício ("KAOS")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (marca fictícia do jogo)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/18873f1c250343afb2f15e3e6021c244/thumbnails/ec30b4a739c145e5a6c5af2c27e8216b/bca7b156f9c84e8aba9c1c98e3b06386.jpeg
- **Resumo (pt-BR):** Carro de drift anguloso para uma marca fictícia sem nome, com a livery pessoal favorita do autor no jogo Detonation Racing.
- **Descrição original (API):** The sleek and angular drift car for an unnamed fictional car brand. This is my personal favourite livery for this car in the game!  Created for the action racing game DETONATION RACING, developed by Electric Square.  Take a look at some neat renders at https://www.artstation.com/artwork/DA2xke
- **Alerta legal:** Sem licença e sem download. Criado para Detonation Racing (Electric Square); design e jogo são IP do estúdio/produtora.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Detonation Racing/Electric Square
- **Tags:** automotive, drift, fictional, livery, car

#### 8. Hummer H1 monster truck

- **Link:** https://sketchfab.com/3d-models/hummer-h1-monster-truck-54ec515cf2d345e999b5ac3c0ada7ff9
- **UID:** `54ec515cf2d345e999b5ac3c0ada7ff9`  |  **Publicado:** 2017-12-14  |  **Faces:** 48.378  |  **Vértices:** 32.659
- **Tipo:** Monster truck (Hummer H1)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Hummer (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/54ec515cf2d345e999b5ac3c0ada7ff9/thumbnails/74820622245042518dab7afcb13a59f1/5fa30fd9bff24232a56bd86754a10527.jpeg
- **Resumo (pt-BR):** Hummer H1 transformado em monster truck para Asphalt Xtreme; a cena inclui pedra/texturas de Yughues (terceiro).
- **Descrição original (API):** Heavy cavalry is here!  This was one of my favourite models to work on for Asphalt Xtreme. Lots of cool detail in there so it made this one a lot of fun to create.  The awesome (and free) rock model & textures in this scene is by Yughues at deviantart: http://fav.me/dbkgnmj
- **Alerta legal:** Sem licença e sem download. Marca real Hummer, criado para Asphalt Xtreme/Gameloft e contém asset de terceiro (pedra/texturas de Yughues) na cena.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Hummer; IP de Asphalt Xtreme/Gameloft; Asset de terceiro na cena (Yughues)
- **Tags:** truck, offroad, hummer, xtreme, h1, asphalt, military, car, monster

#### 10. Mini All4Racing X-Raid

- **Link:** https://sketchfab.com/3d-models/mini-all4racing-x-raid-1b9d91ca69ae46b880ccbedbeab6bc17
- **UID:** `1b9d91ca69ae46b880ccbedbeab6bc17`  |  **Publicado:** 2017-10-30  |  **Faces:** 40.471  |  **Vértices:** 26.017
- **Tipo:** Carro de rally-raid (Mini All4Racing X-Raid)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Mini (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/1b9d91ca69ae46b880ccbedbeab6bc17/thumbnails/9f59352c2569448ba23dd2dcae8c1d1d/b777b45424274c7689b80425e5c1bdf6.jpeg
- **Resumo (pt-BR):** Mini All4Racing X-Raid em cena no deserto do Saara ao nascer do sol, criado para atualização anterior de Asphalt Xtreme.
- **Descrição original (API):** Another rally car created for Asphalt Xtreme! This car is from an earlier update but it took a while to create create the more special scene. I shot the background at Sahara desert camp at sunrise on June 24th. https://ollite20.deviantart.com/art/Sahara-sunrise-360-690442110  There are some issues with the transparent objects in there that I'm not fully happy with but it'll do for now.
- **Alerta legal:** Sem licença e sem download. Marca real Mini e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Mini; IP de Asphalt Xtreme/Gameloft
- **Tags:** mini, dune, videogame, rally, desert, morocco, sand, offroad, Dakar, sahara, all4racing, xraid, asphalt-xtreme, car

#### 11. Porsche Macan

- **Link:** https://sketchfab.com/3d-models/porsche-macan-a22cb931acf34510a7e88074532b6720
- **UID:** `a22cb931acf34510a7e88074532b6720`  |  **Publicado:** 2017-10-18  |  **Faces:** 49.580  |  **Vértices:** 52.174
- **Tipo:** SUV esportivo (Porsche Macan)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Porsche (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/a22cb931acf34510a7e88074532b6720/thumbnails/e738fffc63ac4822b1f6a12ecc40bfc7/464fbd06b5fc48afaae8f745ce38ba28.jpeg
- **Resumo (pt-BR):** Porsche Macan criado para a 7ª atualização de Asphalt Xtreme, exibido com duas liveries na mesma cena.
- **Descrição original (API):** The beautiful Porsche Macan created for Asphalt Xtreme's 7th update. This time with two liveries in the same scene because I couldn't decide which one I like more!
- **Alerta legal:** Sem licença e sem download. Marca real Porsche e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Porsche; IP de Asphalt Xtreme/Gameloft
- **Tags:** porsche, suv, videogame, rally, offroad, android, ios, xtreme, gameloft, asphalt, macan, car

#### 12. Chevrolet 3100 monster pickup

- **Link:** https://sketchfab.com/3d-models/chevrolet-3100-monster-pickup-e1e08c1bbb96457c9560a52a4f5ecf0a
- **UID:** `e1e08c1bbb96457c9560a52a4f5ecf0a`  |  **Publicado:** 2016-11-15  |  **Faces:** 44.816  |  **Vértices:** 25.965
- **Tipo:** Picape monster (Chevrolet 3100)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Chevrolet (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/e1e08c1bbb96457c9560a52a4f5ecf0a/thumbnails/03f55161f5e34d95a7efbc71376176ef/66432a72b6fa439dbbfd5c58501288a9.jpeg
- **Resumo (pt-BR):** Chevrolet 3100 transformada em picape monster, criada para Asphalt Xtreme por Gameloft.
- **Descrição original (API):** Created for Asphalt Xtreme by Gameloft.
- **Alerta legal:** Sem licença e sem download. Marca real Chevrolet e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Chevrolet; IP de Asphalt Xtreme/Gameloft
- **Tags:** truck, chevrolet, pickup, chevy, xtreme, gameloft, asphalt, 3100, game, monster

#### 14. BMW X6

- **Link:** https://sketchfab.com/3d-models/bmw-x6-3316ab5350cb41a68953ef4e6896b2fd
- **UID:** `3316ab5350cb41a68953ef4e6896b2fd`  |  **Publicado:** 2017-03-27  |  **Faces:** 40.657  |  **Vértices:** 23.324
- **Tipo:** SUV esportivo (BMW X6)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — BMW (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/3316ab5350cb41a68953ef4e6896b2fd/thumbnails/aca1e7d4ad2c4625976f61c17806e261/b528718a31d3427b9fbe4da4b3c07c8a.jpeg
- **Resumo (pt-BR):** BMW X6 criado para a 3ª atualização de Asphalt Xtreme.
- **Descrição original (API):** Another car created for Asphalt Xtreme's 3rd update!
- **Alerta legal:** Sem licença e sem download. Marca real BMW e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real BMW; IP de Asphalt Xtreme/Gameloft
- **Tags:** bmw, windows, videogame, offroad, android, ios, X6, xtreme, gameloft, asphalt, vehicle, pbr, car

#### 15. Borchia V8 - fictional grand tourer sports car

- **Link:** https://sketchfab.com/3d-models/borchia-v8-fictional-grand-tourer-sports-car-251c700d13954e1896222f7584ef624d
- **UID:** `251c700d13954e1896222f7584ef624d`  |  **Publicado:** 2017-11-15  |  **Faces:** 167.079  |  **Vértices:** 105.443
- **Tipo:** Gran turismo esportivo fictício (Borchia V8)  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (fictício)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/251c700d13954e1896222f7584ef624d/thumbnails/ec63eeb823e94e46af61e62ac9bd8633/0361f8109e8c4289bc703e6351a6b779.jpeg
- **Resumo (pt-BR):** Gran turismo fictício Borchia V8 em cena com vegetação de Yughues; a versão original do carro é vendida à parte (Borchia V8 VC).
- **Descrição original (API):** Another day, another paint color.  The bush assets were created and shared by Yughues on deviantart: http://fav.me/d7htz3v  The original version of this car model (without the environment assets) is available for sale: https://sketchfab.com/models/cd4ffabca37840cfa49f3d8f6742e448
- **Alerta legal:** A cena não tem licença nem download (isDownloadable=false) e inclui vegetação de terceiro (Yughues). A versão original indicada na descrição (Borchia V8 VC) é paga e tem licença Editorial — imprópria para jogo comercial.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Asset de terceiro na cena (vegetação de Yughues); Versão original à venda tem licença Editorial
- **Tags:** automotive, supercar, v8, deep, metallic, fictional, borchia, carpaint, clearcoat, design, car

#### 16. "RUFFIAN" fictional truck - DETONATION RACING

- **Link:** https://sketchfab.com/3d-models/ruffian-fictional-truck-detonation-racing-7217db7ce1ae4f32af48678d5248353b
- **UID:** `7217db7ce1ae4f32af48678d5248353b`  |  **Publicado:** 2022-03-16  |  **Faces:** 87.092  |  **Vértices:** 51.002
- **Tipo:** Picape fictícia de rua ("RUFFIAN")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (marca fictícia do jogo)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/7217db7ce1ae4f32af48678d5248353b/thumbnails/9ec48856cc6c42dbaf91af26093d53cb/234da02223ff48bda8c3aa98b1d397c3.jpeg
- **Resumo (pt-BR):** Picape de corrida de rua fictícia apresentada em Detonation Racing.
- **Descrição original (API):** The RUFFIAN is a badass street racing truck featured in the action racing game DETONATION RACING.  More renders on my Artstation: https://www.artstation.com/artwork/B32lE6
- **Alerta legal:** Sem licença e sem download. Criado para Detonation Racing (Electric Square); design e jogo são IP do estúdio/produtora.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Detonation Racing/Electric Square
- **Tags:** truck, pickup, automotive, fictional, vehicle, racing, car, detonation

#### 17. "Lynx RAIDER" off-road hot rod

- **Link:** https://sketchfab.com/3d-models/lynx-raider-off-road-hot-rod-01988132ab554c708d5e32a9361865fd
- **UID:** `01988132ab554c708d5e32a9361865fd`  |  **Publicado:** 2017-09-27  |  **Faces:** 20.055  |  **Vértices:** 21.514
- **Tipo:** Hot rod off-road fictício ("Lynx RAIDER")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (marca fictícia Lynx)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/01988132ab554c708d5e32a9361865fd/thumbnails/40928046a1c74563a6209e9182486cc0/8e9071b4adf1455a8aba031d434f0959.jpeg
- **Resumo (pt-BR):** Hot rod off-road de marca fictícia (Lynx) com visual rat rod, criado para Asphalt Xtreme.
- **Descrição original (API):** A fictional brand hot rod created for Asphalt Xtreme, here with the rat rod look!
- **Alerta legal:** Sem licença e sem download. Ainda que a marca seja fictícia, foi criado para Asphalt Xtreme/Gameloft; uso exigiria autorização da Gameloft e do autor.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Asphalt Xtreme/Gameloft
- **Tags:** videogame, offroad, raider, hotrod, xtreme, gameloft, asphalt, lynx, car

#### 19. Mini John Cooper Works

- **Link:** https://sketchfab.com/3d-models/mini-john-cooper-works-9cb45037aa994311865651a5856bf8d7
- **UID:** `9cb45037aa994311865651a5856bf8d7`  |  **Publicado:** 2017-12-21  |  **Faces:** 36.940  |  **Vértices:** 23.790
- **Tipo:** Carro de rally (Mini John Cooper Works)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Mini (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/9cb45037aa994311865651a5856bf8d7/thumbnails/b316c4f7b6bc4f96aa86a99d8a22c7cd/58ebf064518f448c958cd156cfede260.jpeg
- **Resumo (pt-BR):** Mini John Cooper Works em preparação completa de rally, criado para Asphalt Xtreme.
- **Descrição original (API):** The Mini JCW in full rally trim, created for Asphalt Xtreme!
- **Alerta legal:** Sem licença e sem download. Marca real Mini e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Mini; IP de Asphalt Xtreme/Gameloft
- **Tags:** mini, cooper, videogame, rally, john, works, xtreme, asphalt, car

#### 20. "VANDAL" fictional SUV - DETONATION RACING

- **Link:** https://sketchfab.com/3d-models/vandal-fictional-suv-detonation-racing-addd0c10d83e4d5ea7defece8c202366
- **UID:** `addd0c10d83e4d5ea7defece8c202366`  |  **Publicado:** 2022-04-20  |  **Faces:** 105.742  |  **Vértices:** 60.998
- **Tipo:** SUV fictício ("VANDAL")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (marca fictícia do jogo)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/addd0c10d83e4d5ea7defece8c202366/thumbnails/b42b64472b1f4ee589dc13068fbaacc0/30ebbdd1caa4441cb21efb44e624845e.jpeg
- **Resumo (pt-BR):** SUV fictício de linhas facetadas e angulares; terceiro e último modelo da marca fictícia criada para Detonation Racing.
- **Descrição original (API):** The "VANDAL" is a fictional SUV for an unnamed fictional car brand. The general styling of the brand is faceted and angular. This was the third and last model to be created for the brand.
- **Alerta legal:** Sem licença e sem download. Criado para Detonation Racing (Electric Square); design e jogo são IP do estúdio/produtora.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Detonation Racing/Electric Square
- **Tags:** suv, automotive, fictional, vehicle, racing, car, detonation

#### 23. Mitsubishi Lancer Evo X

- **Link:** https://sketchfab.com/3d-models/mitsubishi-lancer-evo-x-f1ca1d720433485a9cceb8b15a2a9244
- **UID:** `f1ca1d720433485a9cceb8b15a2a9244`  |  **Publicado:** 2017-03-22  |  **Faces:** 36.752  |  **Vértices:** 20.779
- **Tipo:** Carro de rally (Mitsubishi Lancer Evo X)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Mitsubishi (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/f1ca1d720433485a9cceb8b15a2a9244/thumbnails/3775154408e34309b42a7a372e0c7244/e79823fe48f1426bbe829f0887fb427b.jpeg
- **Resumo (pt-BR):** Mitsubishi Lancer Evolution X criado para a 3ª atualização de Asphalt Xtreme.
- **Descrição original (API):** Mitsubishi Lancer Evolution X created for Asphalt Xtreme!  This car is featured in the 3rd update that is out now.
- **Alerta legal:** Sem licença e sem download. Marca real Mitsubishi e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Mitsubishi; IP de Asphalt Xtreme/Gameloft
- **Tags:** windows, videogame, rally, mitsubishi, lancer, evolution, evo, android, ios, xtreme, gameloft, asphalt, ollitei

#### 24. Goblin V12 Trackmania2

- **Link:** https://sketchfab.com/3d-models/goblin-v12-trackmania2-b6327eaee2694d5a89e26fbaff66bc9d
- **UID:** `b6327eaee2694d5a89e26fbaff66bc9d`  |  **Publicado:** 2015-01-24  |  **Faces:** 69.234  |  **Vértices:** 37.030
- **Tipo:** Supercarro fictício (variação do Goblin V12)  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (fictício)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/b6327eaee2694d5a89e26fbaff66bc9d/thumbnails/791414da7c964de0b7f08af861ba381f/2cc9a4e178314472b1a5b1838f1aef81.jpeg
- **Resumo (pt-BR):** Versão do Goblin V12 de 2013 publicada para TrackMania 2; o autor a disponibilizou no Steam Workshop.
- **Descrição original (API):** A friend suggested I build my car project from 2013 here as well.  Drive it in TrackMania2! See here: http://fav.me/d7b5hon Also found on Steam Workshop.
- **Alerta legal:** Variação direta do Goblin V12 já usado no jogo; sem licença e sem download (isDownloadable=false). Não serve como carro "novo" e não há autorização de uso na Sketchfab.
- **Requisito de login Sketchfab:** Não há download na Sketchfab nem com login; o autor menciona o Steam Workshop/TrackMania 2, mas isso não concede licença para este jogo.
- **Motivo(s) de descarte:** Variação direta do V12 Goblin já presente no jogo; Licença ausente (todos os direitos reservados); isDownloadable=false (sem download)
- **Tags:** goblin, videogame, automotive, supercar, fictional, v12, trackmania, design, car

#### 25. "SPECTRE" fictional supercar - DETONATION RACING

- **Link:** https://sketchfab.com/3d-models/spectre-fictional-supercar-detonation-racing-dde3a6e86fa14b63bd78fa2d830cd25a
- **UID:** `dde3a6e86fa14b63bd78fa2d830cd25a`  |  **Publicado:** 2022-05-23  |  **Faces:** 340.182  |  **Vértices:** 188.398
- **Tipo:** Supercarro elétrico fictício ("SPECTRE")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (marca fictícia NWE)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/dde3a6e86fa14b63bd78fa2d830cd25a/thumbnails/9f5ab1319cc546448239b1183da86664/ef6c036bf61e4125afff687d94a0e1fd.jpeg
- **Resumo (pt-BR):** Supercarro da marca fictícia NWE, último da marca a ser projetado e favorito pessoal do autor em Detonation Racing.
- **Descrição original (API):** The supercar of the fictional brand "NWE" is known as "SPECTRE" in the action racing game DETONATION RACING. The SPECTRE was the last NWE to be designed and I am personally super happy on how it turned out. Definitely a personal favourite!  Let me know what you think!
- **Alerta legal:** Sem licença e sem download. Veículo da marca fictícia NWE criado para Detonation Racing (Electric Square); design e jogo são IP do estúdio/produtora.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Detonation Racing/Electric Square
- **Tags:** square, automotive, supercar, racecar, fictional, racing, car, electric, detonation

#### 26. "American 01" - Bugbear's Wreckfest

- **Link:** https://sketchfab.com/3d-models/american-01-bugbears-wreckfest-bc4258abfdab47dba228b4bddcf9260b
- **UID:** `bc4258abfdab47dba228b4bddcf9260b`  |  **Publicado:** 2017-11-27  |  **Faces:** 125.708  |  **Vértices:** 80.954
- **Tipo:** Muscle car fictício ("American 01")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (fictício)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/bc4258abfdab47dba228b4bddcf9260b/thumbnails/04203cc151a54580bdca1220c752ab40/25dc665773d542139d936161f6495b2c.jpeg
- **Resumo (pt-BR):** Muscle car fictício com influências de carros americanos dos anos 1970, criado por volta de 2013 para Wreckfest (Bugbear).
- **Descrição original (API):** A fictional muscle car with styling cues from various 70's American muscle cars. Created around 2013 for Wreckfest by Bugbear Entertainment! The game can be found on Steam.  I don't have any of the original textures so I whipped up a new set for this scene!
- **Alerta legal:** Sem licença e sem download. Criado para Wreckfest (Bugbear Entertainment): design e jogo são IP do estúdio; exigiria autorização.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Wreckfest/Bugbear Entertainment
- **Tags:** muscle, next, bugbear, wreckfest, game, car

#### 27. Mercedes-Benz C63 AMG Touring Car 2016

- **Link:** https://sketchfab.com/3d-models/mercedes-benz-c63-amg-touring-car-2016-ee59a632b09042db8d38f9364acb13ff
- **UID:** `ee59a632b09042db8d38f9364acb13ff`  |  **Publicado:** 2017-09-21  |  **Faces:** 31.777  |  **Vértices:** 18.784
- **Tipo:** Carro de turismo (Mercedes-Benz C63 AMG Touring Car 2016)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Mercedes-Benz (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/ee59a632b09042db8d38f9364acb13ff/thumbnails/f7225b975186478c9c8906f0f6b120c9/d7159be7fe93490a9250f3d2e33ff9f0.jpeg
- **Resumo (pt-BR):** Mercedes-Benz C63 AMG de turismo em fibra de carbono sem pintura, criado para a 6ª atualização de Asphalt Xtreme.
- **Descrição original (API):** A bit unusual car model created for Asphalt Xtreme's 6th update, in beautiful unpainted carbon fiber!  This was a fun car to work on because of all the cool shapes in there.
- **Alerta legal:** Sem licença e sem download. Marca real Mercedes-Benz e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Mercedes-Benz; IP de Asphalt Xtreme/Gameloft
- **Tags:** videogame, touring, benz, MERCEDES, amg, dtm, xtreme, gameloft, c63, asphalt, car, race

#### 28. C7 Corvette rally car

- **Link:** https://sketchfab.com/3d-models/c7-corvette-rally-car-0244735e425a4625bfa4d83267e7827a
- **UID:** `0244735e425a4625bfa4d83267e7827a`  |  **Publicado:** 2017-11-11  |  **Faces:** 33.632  |  **Vértices:** 22.057
- **Tipo:** Carro de rally (C7 Corvette)  |  **Veículo terrestre?** Sim  |  **Marca real?** Sim — Chevrolet Corvette (marca real)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/0244735e425a4625bfa4d83267e7827a/thumbnails/09f6611e50c44010895f9442f92eda4b/528878afb15e44adbc4c084f83d58820.jpeg
- **Resumo (pt-BR):** Chevrolet Corvette C7 em preparação de rally com visual "sorriso", criado para Asphalt Xtreme.
- **Descrição original (API):** Another one built for Asphalt Xtreme; a Corvette in rally trim and with a vicious grin! This one here is a mix of two visual variations of the car in the game.
- **Alerta legal:** Sem licença e sem download. Marca real Chevrolet Corvette e criado para Asphalt Xtreme/Gameloft; exigiria autorização da Gameloft e clearance de marca.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); Marca real Chevrolet Corvette; IP de Asphalt Xtreme/Gameloft
- **Tags:** mouth, videogames, chevrolet, rally, muscle, teeth, corvette, offroad, xtreme, grin, asphalt, racing, car

#### 29. "VORTEX" fictional drift car - DETONATION RACING

- **Link:** https://sketchfab.com/3d-models/vortex-fictional-drift-car-detonation-racing-4b23e929638247289e3ea8055fa2e1fe
- **UID:** `4b23e929638247289e3ea8055fa2e1fe`  |  **Publicado:** 2022-04-01  |  **Faces:** 294.397  |  **Vértices:** 161.697
- **Tipo:** Carro de drift fictício ("VORTEX")  |  **Veículo terrestre?** Sim  |  **Marca real?** Não — Nenhuma marca real declarada (marca fictícia do jogo)
- **Licença:** Nenhuma / sem licença informada
- **Download:** `isDownloadable=false`  |  **Preço:** Gratuito  |  **Status:** **NÃO ELEGÍVEL**
- **Thumbnail 720:** https://media.sketchfab.com/models/4b23e929638247289e3ea8055fa2e1fe/thumbnails/a766fc12eb94458699b5cae3365d57c4/28d28bad6c37466cb8ddbc08636003af.jpeg
- **Resumo (pt-BR):** Carro de drift com motor V8, primeiro veículo desenvolvido para Detonation Racing e um dos favoritos do autor.
- **Descrição original (API):** The VORTEX as it is known in the action racing game "DETONATION RACING". This was the first car to be developed and I am very proud on how this car turned out! Let me know in the comments what you think of it!  High quality renders of this car and others in the game can be seen on my Artstation page: https://www.artstation.com/artwork/ArXPXe
- **Alerta legal:** Sem licença e sem download. Criado para Detonation Racing (Electric Square); design e jogo são IP do estúdio/produtora.
- **Requisito de login Sketchfab:** Não há download disponível, nem com login; somente contato direto com autor/estúdio.
- **Motivo(s) de descarte:** Licença ausente (todos os direitos reservados); isDownloadable=false (sem download); IP de Detonation Racing/Electric Square
- **Tags:** muscle, automotive, drift, fictional, sports-car, livery, vehicle, racing, car, detonation

## Alertas legais gerais

- **Licença ausente não significa domínio público.** No Brasil e na maioria das jurisdições, obra sem licença explícita é protegida por direitos autorais (todos os direitos reservados). Os 23 modelos sem licença não podem ser usados no jogo sem autorização expressa do autor — e, quando criados para estúdios, também do estúdio contratante.
- **Trabalhos para jogos de terceiros:** 13 modelos de Asphalt Xtreme (Gameloft), 7 de Detonation Racing (Electric Square), 1 de Wreckfest (Bugbear), além do Goblin/TrackMania 2. O autor pode ter cedido direitos patrimoniais aos estúdios; não há como assumir licença permissiva só pela publicação no portfólio Sketchfab.
- **Marcas reais:** 13 modelos declaram marca real (GMC, Chevrolet, Equus, Hummer, Mini, Porsche, Citroën, BMW, Mitsubishi, Mercedes-Benz) e o JetVette tem referência a Corvette (tags Chevrolet/Corvette e nome). Mesmo com licença aberta, modelos de marcas reais exigiriam análise de propriedade industrial/direito de imagem; não foram encontrados modelos de marca real com CC BY/CC0 no perfil.
- **Licença Editorial:** Citroën 12CV, 2085 Restomod JetVette e Borchia V8 VC têm licença Editorial da Sketchfab, que permite uso apenas em conexão com eventos jornalísticos ou de interesse público — não serve para jogo comercial. As tags/descrições ainda adicionam marcas reais (Citroën/Chevrolet) ou desenho de terceiro (Gary Campesi, Matteo Pandolfi).
- **Assets de terceiros citados nas descrições:** C10, Hummer H1 e Borchia V8 (vegetação/pedras/texturas de Yughues); Sci-fi Motorcycle e Citroën 12CV (concept de Gavin Manners/Gary Campesi); Borchia V8 VC (esboço de Matteo Pandolfi). Isso pode criar camadas adicionais de direitos.
- **V12 Goblin (já no jogo):** é o único modelo CC BY 4.0. Se o jogo já o utiliza, a obrigação de atribuição continua: creditar `ollitei` (Olli Teittinen, conforme links das descrições), informar o link do modelo e da licença CC BY 4.0 e indicar se houve modificações. Esta pesquisa não reavaliou a atribuição já existente no jogo.
- **Goblin V12 Trackmania2:** é variação direta do mesmo design do Goblin já usado; foi descartado também por ser variação direta e por não ter licença nem download.
- **Itens não-veículo:** capacete full-face e botas/luvas femininas não são carros/veículos terrestres; além disso são pagos, Standard e sem download.
- **Thumbnails/folhas:** como não há elegíveis além do Goblin, não foram baixadas miniaturas 720 nem montadas folhas de contato `ollitei_restantes_N.jpg` (critério 3). As URLs 720 de todos os modelos estão no JSON.

## Arquivos gerados

- `referencias_assets/carros/ollitei_restantes.md` — este relatório.
- `referencias_assets/carros/ollitei_restantes.json` — catálogo estruturado completo (31 modelos, licenças, descrições, alertas, URLs, thumbnails 720).
- Evidências brutas da API (fora do repositório): `/tmp/opencode/ollitei_search/models_details_all.json` e `/tmp/opencode/ollitei_search/model_<uid>.json`.

### Nota sobre os critérios

Critério de elegibilidade aplicado: **CC0 ou CC BY 4.0 + `isDownloadable=true` + gratuito + veículo terrestre + sem marca real de terceiros + não ser o V12 Goblin nem variação direta já usada**. Resultado: **0 modelos restantes**.
