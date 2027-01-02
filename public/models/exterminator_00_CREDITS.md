# Exterminator '00 (asset 3D) — créditos e licença

- **Modelo original:** "Exterminator '00 - Low poly model" por **Daniel Zhabotinsky** (14.803 faces na API do Sketchfab; 14.789 triângulos no GLB)
  - Fonte: https://sketchfab.com/3d-models/exterminator-00-low-poly-model-857f048c4bbb40b4be4fb0b765a52116
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Exterminator '00 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "A model I made a few years ago under the influence of nostalgia for PS2 Games. I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day. 22.03.2025 Update - Repaired body lines, updated geometry, materials, rims. Basicly new model."
- **Sobre o veículo:** design fictício estilo GTA — supercarro dos anos 2000, sem nome nem logotipo de montadora real. No jogo o carro aparece como "Exterminator '00".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Exterminator_Root`, `BodyShell`, suspensão, direção e rodas), preparado para tração integral (AWD) nas configurações do jogo, normalização para ~4,4 m, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol, lanternas de freio, setas e ré), mascaramento dos atlas de emblemas e de placa mantendo apenas o que o carro usa (o restante do atlas original, com centenas de emblemas e paródias de terceiros em área não usada, foi removido), mascaramento da textura inferior removendo o que não é coberto por UV, texturas em WebP e geometria quantizada (GLB final em `public/models/exterminator_00.glb`).
- **Emblemas e textos visíveis:** emblema oval "Bolt" (dianteiro e traseiro), letras cromadas "EXTERMINATOR", "SPECIAL" e emblema "SPL" (fictícios), placa traseira "TRM 2200" com selos "DMV", "California" e adesivo "CA 1031" (pastiche genérico de placa dos EUA, numeração fictícia) e pneus "KAMASTONE SPECIAL / SP TIRE COMPOUND / TCB SERIES TIRE" com marcação lateral de medida estilizada ("228/88NOT R" no atlas) (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Geração do asset:** pipeline em `scripts/build_exterminator_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
