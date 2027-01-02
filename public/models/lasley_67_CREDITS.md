# Lasley '67 (asset 3D) — créditos e licença

- **Modelo original:** "Lasley '67 - Low poly model" por **Daniel Zhabotinsky** (21.050 faces)
  - Fonte: https://sketchfab.com/3d-models/lasley-67-low-poly-model-1269720ec7b84c899eac77c1d325141e
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."
- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Lasley '67 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "The inspiration for it was a famous British compact of the 60s." Em seguida o autor dá permissão incondicional de uso, modificação e incorporação em produto digital.
- **Sobre o veículo:** design fictício estilo GTA — compacto clássico britânico dos anos 60, sem nome nem logotipo de montadora real. No jogo o carro aparece como "Lasley '67".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Lasley_Root`, `BodyShell`, suspensão, direção e rodas), normalização para ~3,0–3,1 m, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol/lanterna de freio/seta/ré), mascaramento dos atlas de emblemas e de placa (mantidos apenas os emblemas fictícios usados pelo carro e sua placa; o restante do atlas original foi removido), texturas em WebP e geometria quantizada.
- **Emblemas e textos visíveis:** emblema circular com Union Jack ladeado por asas cromadas e wordmark "LASLEY" (fictícios, marca imaginária do modelo), placas preta com caracteres/selos genéricos (glifos do alfabeto, "DWA", "M", "B", "18", script "California", mini-placa "18 3E" — numeração/design fictícios) e pneus "KAMASTONE SPECIAL / SP TIRE COMPOUND" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Mascaramento legal:** o atlas original de emblemas (`Carbadges_misc_U`, 1024²) continha ~100 emblemas paródicos/realistas de terceiros (incluindo roundel azul-branco tipo BMW, roundel azul-branco tipo VW, brasão tipo Porsche, oval azul tipo Ford, escudo tipo Warner) não usados pelo carro (99% da textura) — foram zerados, inclusive no mapa de normal, mantendo só os 2 retângulos usados. O atlas de placas também foi mascarado mantendo apenas as regiões usadas. Arquivo final: `public/models/lasley_67.glb` (~1,38 MB, texturas WebP, geometria quantizada). Nenhum nome ou logotipo de montadora real.
- **Geração do asset:** pipeline em `scripts/build_lasley_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
