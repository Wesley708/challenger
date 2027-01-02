# Sialia SW '68 (asset 3D) — créditos e licença

- **Modelo original:** "Sialia SW '68 - Low poly model" por **Daniel Zhabotinsky** (18.049 faces)
  - Fonte: https://sketchfab.com/3d-models/sialia-sw-68-low-poly-model-eea2291a90f04a4b860c9e74be14f2d6
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Sialia SW '68 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "A budget Japanese station wagon model from the 60s for the North American markets."
- **Sobre o veículo:** design fictício estilo GTA — perua clássica japonesa dos anos 60 (mercado norte-americano), sem nome nem logotipo de montadora real. No jogo o carro aparece como "Sialia SW '68".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Sialia_Root`, `BodyShell`, suspensão, direção e rodas), normalização para 4,15 m, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol/neblina, freio, seta e ré), mascaramento dos atlas de emblemas e de placa mantendo apenas o que o carro usa (o restante do atlas original, com marcas/paródias de terceiros em área não usada, foi removido), texturas em WebP e geometria quantizada (GLB final ≈1,62 MB).
- **Emblemas e textos visíveis:** emblemas "DATTO" e letras "SIALIA" / "228" / "SW" (fictícios), placa "STEELHEAVEN / DT02868 / DMV / 10 31" (fictícia, sem estado real) e pneus "KAMASTONE SPECIAL / SP TIRE COMPOUND / TOP SERIES TIRE / 225/50R16" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Geração do asset:** pipeline em `scripts/build_sialia_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
