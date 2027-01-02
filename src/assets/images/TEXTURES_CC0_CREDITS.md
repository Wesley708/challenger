# Texturas CC0 — créditos e licenças

Todas as texturas abaixo são **CC0 1.0 Universal (Domínio Público)** — uso pessoal e comercial, modificação e redistribuição livres, sem necessidade de atribuição e sem risco de processo por direitos autorais.

## Grama do cenário (terreno, acostamento, veredas)

| Arquivo no jogo | Origem | Autor | Licença | Tamanho |
| --- | --- | --- | --- | --- |
| `pbr_lawn_grass_albedo.jpg` | [ambientCG — Grass005](https://ambientcg.com/view?id=Grass005) (`Grass005_1K-JPG_Color.jpg`) | ambientCG (Charlotte Krause / StruffelProductions) | CC0 1.0 | 1024×1024, ~255 KB |
| `pbr_lawn_grass_normal.jpg` | [ambientCG — Grass005](https://ambientcg.com/view?id=Grass005) (`Grass005_1K-JPG_NormalGL.jpg`) | ambientCG (Charlotte Krause / StruffelProductions) | CC0 1.0 | 512×512, ~56 KB |

- Download original: `https://ambientcg.com/get?file=Grass005_1K-JPG.zip`
- Modificações feitas para o jogo: albedo convertido para JPEG progressivo 1024px (qualidade 80); normal map OpenGL reduzido para 512px (qualidade 85). Textura original é seamless/tileable e foi mantida sem alteração de cor.
- Aplicação: `src/engine/world/worldTextures.ts` → `createPbrGrassTexture` e `createPbrGrassNormalTexture` (tiling 112×121 no terreno de 1260×1360 m; também usado no acostamento/veredas do mapa Costa).

## Neve do cenário alpino (Pico Glacial)

| Arquivo no jogo | Origem | Autor | Licença | Tamanho |
| --- | --- | --- | --- | --- |
| `pbr_snow_albedo.jpg` | [ambientCG — Snow004](https://ambientcg.com/view?id=Snow004) (`Snow004_1K-JPG_Color.jpg`) | ambientCG (StruffelProductions) | CC0 1.0 | 1024×1024, ~55 KB |
| `pbr_snow_normal.jpg` | [ambientCG — Snow004](https://ambientcg.com/view?id=Snow004) (`Snow004_1K-JPG_NormalGL.jpg`) | ambientCG (StruffelProductions) | CC0 1.0 | 512×512, ~24 KB |

- Download original: `https://ambientcg.com/get?file=Snow004_1K-JPG.zip`
- Modificações: albedo convertido para JPEG progressivo 1024px (qualidade 82); normal map OpenGL reduzido para 512px (qualidade 86).
- Aplicação: `src/engine/world/worldTextures.ts` → `createPbrAlpineSnowTexture` e `createPbrAlpineSnowNormalTexture` (tiling 56×60 no terreno alpino).

### Observações
- A licença CC0 da ambientCG não exige crédito; este arquivo existe apenas como registro de proveniência.
- As texturas são genéricas (grama e neve), sem logotipos, marcas ou elementos de terceiros.
- As demais texturas procedurais (`createProceduralAlbedo`, `createProceduralNormal`, etc. em `worldTextures.ts`) continuam sendo geradas em canvas pelo próprio jogo, sem material de terceiros.
- As montanhas CC0 (Quaternius) têm créditos separados em `public/assets/models/MOUNTAINS_CC0_CREDITS.md`.
