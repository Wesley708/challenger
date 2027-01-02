# Palomino Special '67 (asset 3D) — créditos e licença

- **Modelo original:** "Palomino Special '67 - Low Poly model" por **Daniel Zhabotinsky** (16.389 faces)
  - Fonte: https://sketchfab.com/3d-models/palomino-special-67-low-poly-model-8419d645064e4b1699d970375e1c3cc7
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Palomino Special '67 - Low Poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "Low poly model of an American Pony-muscle car from the 60s. The model has Unwrapped UVs, a simple interior and engine, but the doors do not open." O autor também indica uma tabela de cores de época para carros muscle: https://www.behance.net/gallery/217757079/Muscle-cars-color-matching-Game-models
- **Sobre o veículo:** design fictício estilo GTA — pony/muscle car americano dos anos 60, sem nome nem logotipo de montadora real (o emblema "Bolt" é uma marca fictícia do universo do autor). No jogo o carro aparece como "Palomino Special '67".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Palomino_Root`, `BodyShell`, suspensão, direção e rodas), normalização para ~4,70 m, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol, lanterna de freio e ré), mascaramento dos atlas de emblemas e de placa mantendo apenas o que o carro usa (o restante do atlas original, com centenas de emblemas de terceiros/paródias em área não usada, foi removido), mascaramento da textura inferior removendo um logotipo real "PIAA" em canto não usado, texturas em WebP e geometria quantizada (GLB final em `public/models/palomino_special.glb`, gerado por `scripts/build_palomino_glb.py` + `gltf-transform` com webp, quantize e prune; tamanho final a confirmar após a geração).
- **Emblemas e textos visíveis:** emblema oval vermelho "Bolt" na dianteira, letras "PALOMINO" na tampa do porta-malas, "SPECIAL" e "427" nas duas laterais dianteiras (marcas e textos fictícios; "427" é uma referência genérica de cilindrada), placa traseira escura "SPCL 427" com selos "DMV", "California" e "98 37" (pastiche genérico de placa dos EUA, numeração fictícia) e pneus "KAMASTONE SPECIAL / SP TIRE COMPOUND / TCS SERIES TIRE" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Geração do asset:** pipeline em `scripts/build_palomino_glb.py` + `gltf-transform` (webp, quantize, prune); GLB final `public/models/palomino_special.glb`.

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
