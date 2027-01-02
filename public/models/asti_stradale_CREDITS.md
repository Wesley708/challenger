# Asti Stradale '89 (asset 3D) — créditos e licença

- **Modelo original:** "Asti Stradale '89 - Low poly model" por **Daniel Zhabotinsky**
  - Fonte: https://sketchfab.com/3d-models/asti-stradale-89-low-poly-model-97b15b067111443ebe05840137b49c65
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."
- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Asti Stradale '89 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Sobre o veículo:** o autor descreve o modelo como "inspired by the legendary Italian rally hatchbacks". Design fictício estilo GTA — inspirado em hatchs de rali italianos, mas sem nome nem logotipo de montadora real. No jogo o carro aparece como "Asti Stradale '89".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Asti_Root`, `BodyShell`, suspensão, direção e rodas), nivelamento do roll embutido, normalização para 4,00 m, centralização, união das peças estáticas na carroceria, separação dos materiais de farol/lanterna de freio/seta/ré, mascaramento dos atlas de emblemas e de placa (mantidos apenas o escudo de cruz vermelha e o logotipo fictício "FOBELLO" e a placa "AST4289" usados pelo carro; o restante do atlas original, que continha marcas paródicas de terceiros, foi removido), texturas 1024 px em WebP e geometria quantizada (GLB final ~1,41 MB).
- **Emblemas e textos visíveis:** "Asti Stradale", "FOBELLO" e escudo de cruz vermelha (marcas fictícias), pneus "KAMASTONE SPECIAL" (fictício) e placa "AST4289". Nenhum logotipo ou nome de montadora real.
- **Geração do asset:** pipeline em `scripts/build_asti_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
