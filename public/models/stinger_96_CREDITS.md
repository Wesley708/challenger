# Stinger '96 (asset 3D) — créditos e licença

- **Modelo original:** "Stinger '96 - Low Poly model" por **Daniel Zhabotinsky** (13.389 faces)
  - Fonte: https://sketchfab.com/3d-models/stinger-96-low-poly-model-a9832fee5393460baf1675fade6f2f25
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."
- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Stinger '96 - Low Poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Sobre o veículo:** design fictício estilo GTA — cupê esportivo boxer dos anos 90. O autor descreve o modelo como "A collective image of Mid 90s European sports coupes with obvious major inspiration by you know what." — ou seja, uma imagem coletiva de cupês esportivos europeus de meados dos anos 90, sem nome nem logotipo de montadora real. No jogo o carro aparece como "Stinger '96".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Stinger_Root`, `BodyShell`, suspensão, direção e rodas), normalização para 4,20 m, centralização, união das peças estáticas na carroceria, separação dos materiais de farol/lanterna de freio/seta/ré, mascaramento dos atlas de emblemas e de placa (mantidos apenas o escudo "BOXER", o wordmark "BOXER", a placa "DWA / california / 1031" e os glifos usados pelo carro; o restante do atlas original, que continha ~80–90 emblemas paródicos de marcas de terceiros em área não usada pelo mesh, foi removido), mascaramento da textura inferior (mantendo só as áreas cobertas pelas UVs — remove um rótulo "PIAA" em canto não usado), texturas em WebP e geometria quantizada (GLB final ≈1,14 MB).
- **Emblemas e textos visíveis:** escudo e wordmark "BOXER" (fictícios), placa "DWA / california / 1031" (elementos genéricos/fictícios) e pneus "KAMASTONE SPECIAL / TCB SERIES TIRE / SP TIRE COMPOUND" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Geração do asset:** pipeline em `scripts/build_stinger_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
