# Milano '95 (asset 3D) — créditos e licença

- **Modelo original:** "Milano '95 - Low poly model" por **Daniel Zhabotinsky** (18.064 faces na página do Sketchfab; 18.048 triângulos no GLB original)
  - Fonte: https://sketchfab.com/3d-models/milano-95-low-poly-model-122a22d210234596ad23623588d0d166
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Milano '95 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "A Low poly model of a mid-90s European compact hatchback. I decided to combine the characteristic design features of the Italian hatchbacks of this period in one car without compromising the visual integrity of generic design. I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day." — modelo low poly de um hatchback compacto europeu de meados dos anos 90, combinando traços característicos dos hatches italianos da época em um carro genérico.
- **Sobre o veículo:** design fictício estilo GTA — hatchback compacto europeu (italiano) de meados dos anos 90, sem nome nem logotipo de montadora real. No jogo o carro aparece como "Milano '95" (tração dianteira, FWD).
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Milano_Root`, `BodyShell`, suspensão, direção e rodas `Wheel_FL`/`Wheel_FR`/`Wheel_RL`/`Wheel_RR`), normalização para ~4,0 m, centralização, configuração de tração dianteira (FWD), união das peças estáticas na carroceria, separação dos materiais de luzes (farol, seta, lanterna de freio e ré — no original as quatro peças já são malhas separadas, mas compartilham o material `UCB_Lights_and_Glass`), separação dos vidros, mascaramento dos atlas de emblemas e de placa mantendo apenas o que o carro usa (o restante do atlas original, com emblemas/paródias de terceiros em área não usada, foi removido), mascaramento da textura inferior (`UCB_BOTTOM`), texturas em WebP e geometria quantizada (GLB final ≈1,5 MB).
- **Emblemas e textos visíveis:** emblema/wordmark "FIDA" (fictício) e escudete com a bandeira italiana no badging da carroceria; pequenas letras traseiras compostas com glifos do atlas (revisar na inspeção visual final); placa genérica com selos fictícios "DMV", "STEELHEAVEN" e "03 13" (pastiche de placa dos EUA, numeração fictícia); pneus "KAMASTONE SPECIAL / SP TIRE COMPOUND / TOP SERIES TIRE / 205/55R15" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Geração do asset:** pipeline em `scripts/build_milano_glb.py` + `gltf-transform` (webp, quantize, prune) e GLB final `public/models/milano_95.glb`.

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
