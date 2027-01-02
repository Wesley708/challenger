# Sanremo '70 (asset 3D) — créditos e licença

- **Modelo original:** "Sanremo '70 - Low poly model" por **Daniel Zhabotinsky** (13.629 faces)
  - Fonte: https://sketchfab.com/3d-models/sanremo-70-low-poly-model-b2261c471645417a8b7e5882d541c248
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Sanremo '70 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "Generic car created while studying the proportions and appearance of Italian cars from the 70s."
- **Sobre o veículo:** design fictício estilo GTA — cupê esportivo italiano dos anos 70, sem nome nem logotipo de montadora real. No jogo o carro aparece como "Sanremo '70".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Sanremo_Root`, `BodyShell`, suspensão, direção e rodas), normalização para 4,20 m, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol/lanterna de freio/ré), mascaramento dos atlas de emblemas e de placa (mantidos apenas o emblema "FIDA", as letras "SANREMO" e a placa "FIDA270 / California / DMV / 98 37" usados pelo carro; o restante do atlas original, que continha centenas de emblemas reais e paródicos de terceiros em área não usada, foi removido), mascaramento da textura inferior removendo um logotipo real "PIAA" em canto não usado, texturas em WebP e geometria quantizada (GLB final ≈1,46 MB).
- **Emblemas e textos visíveis:** emblema e wordmark "FIDA" e letras "SANREMO" (fictícios), placa "FIDA270" com selos "California / DMV / 98 37" (pastiche genérico de placa dos EUA, numeração fictícia) e pneus "KAMASTONE SPECIAL / TCS SERIES TIRE / SP TIRE COMPOUND" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Geração do asset:** pipeline em `scripts/build_sanremo_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
