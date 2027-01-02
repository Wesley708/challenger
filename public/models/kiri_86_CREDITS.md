# Kiri '86 (asset 3D) — créditos e licença

- **Modelo original:** "Kiri '86 - Low poly model" por **Daniel Zhabotinsky** (20.319 faces conforme a API do Sketchfab; 20.314 triângulos no GLB original)
  - Fonte: https://sketchfab.com/3d-models/kiri-86-low-poly-model-5c17c582ef9549798f694b660feea42a
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Kiri '86 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "Model of a typical compact Japanese sedan from the 80s. Use the model as you see fit and have a nice day. 3.12.2021 Uptade: Textured interior, minor defects removed. I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."
- **Sobre o veículo:** design fictício estilo GTA — sedã compacto japonês dos anos 80, sem nome nem logotipo de montadora real. No jogo o carro aparece como "Kiri '86" (carro `kiri`).
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Kiri_Root`, `BodyShell`, suspensão, direção e rodas), normalização para ~4,50 m de comprimento, centralização, correção da inclinação embutida (~0,057°), apoio das rodas no piso, união das peças estáticas na carroceria, separação dos materiais de luzes (farol, lanterna/freio, seta e ré), mascaramento dos atlas de emblemas (cor e normal) e de placa mantendo apenas o que o carro usa (o restante do atlas original, que continha emblemas de terceiros/paródias e nomes de estados dos EUA em área não usada, foi removido), mascaramento da textura inferior compartilhada por UV usada, texturas em WebP e geometria quantizada (pipeline `gltf-transform`: webp, quantize, prune).
- **Emblemas e textos visíveis:** emblema e wordmark "KOROMO" e letras "KIRISE" / "KIRISE 2.4" (fictícios); placa "KRI 4286" com selos "DMV" (azul), "STEELHEAVEN" e "10 31" (fictícia, numeração de 7 caracteres, sem estado real; mesma arte na dianteira e na traseira) e pneus "KAMASTONE SPECIAL / SP TIRE COMPOUND / TCS SERIES TIRE / 228/50R14" (fictícios). Interior e parte inferior não trazem marca legível. Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Geração do asset:** pipeline em `scripts/build_kiri_glb.py` + `gltf-transform` (webp, quantize, prune), com o GLB final em `public/models/kiri_86.glb`.

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
