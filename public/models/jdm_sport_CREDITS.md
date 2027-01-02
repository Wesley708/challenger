# JDM Sport '99 (asset 3D) — créditos e licença

- **Modelo original:** "JDM Sport '99 - Low Poly model" por **Daniel Zhabotinsky**
  - Fonte: https://sketchfab.com/3d-models/jdm-sport-99-low-poly-model-6dd4ae19c454414d9eed2bc524515d78
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."
- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "JDM Sport '99 - Low Poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "Low Poly model of Japanese Sportcar of the 90s. The model has Unwrapped UVs, a simple interior and engine, but the doors do not open." (~23.191 faces)
- **Sobre o veículo:** design fictício estilo GTA — inspirado em cupês esportivos japoneses dos anos 90, mas sem nome nem logotipo de montadora real. No jogo o carro aparece como "JDM Sport '99".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Jdm_Root`, `BodyShell`, suspensão, direção e rodas), normalização para 4,40 m, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol/lanterna de freio/seta/ré), mascaramento dos atlas de emblemas e de placa (mantidos apenas o emblema circular "DATTO", o wordmark "DATTO", as letras "GALLO" e a placa "California / DMV / 1031 / GAL3499" usados pelo carro; o restante do atlas original, que continha centenas de emblemas de marcas reais e paródias de terceiros em área não usada pelo mesh, foi removido), texturas em WebP e geometria quantizada (GLB final ≈1,72 MB).
- **Emblemas e textos visíveis:** "DATTO" (emblema circular + wordmark, fictício), "GALLO" (fictício), placa "California / DMV / 1031 / GAL3499" (layout genérico de placa dos EUA, numeração fictícia) e pneus "KAMASTONE SPECIAL / TCB SERIES TIRE / SP TIRE COMPOUND" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Geração do asset:** pipeline em `scripts/build_jdm_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
