# Thunderbolt '96 (asset 3D) — créditos e licença

- **Modelo original:** "Thunderbolt '96 - Low Poly Model" por **Daniel Zhabotinsky** (18.799 faces)
  - Fonte: https://sketchfab.com/3d-models/thunderbolt-96-low-poly-model-25a4ff2002834ec1b4441c57ecd7ca9f
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."
- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Thunderbolt '96 - Low Poly Model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "Low Poly model of Japanese rally sedan of the 90s. The model has Unwrapped UVs, a simple interior and engine, but the doors do not open." Em seguida o autor dá permissão incondicional de uso, modificação e incorporação em produto digital.
- **Sobre o veículo:** design fictício estilo GTA — cupê de rali japonês dos anos 90, de cor amarela, sem nome nem logotipo de montadora real. O autor descreve o modelo como um "Japanese rally sedan of the 90s". No jogo o carro aparece como "Thunderbolt '96".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Thunderbolt_Root`, `BodyShell`, suspensão, direção e rodas), normalização para ~4,4–4,6 m, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol/lanterna de freio/seta/ré), mascaramento dos atlas de emblemas e de placa (mantidos apenas os emblemas fictícios usados pelo carro e sua placa; o restante do atlas original foi removido), texturas em WebP e geometria quantizada.
- **Emblemas e textos visíveis:** emblema triangular vermelho/preto (fictício), textos cromados "RALLYE", "IWABATSU" (marca fictícia/paródia) e "THUNDERBOLT" (letras do alfabeto do atlas), placa "TNB 4496" com selos genéricos "DMV / California / 1031" (pastiche de placa da Califórnia, sem marca de terceiro) e pneus "KAMASTONE SPECIAL / TCB SERIES TIRE / SP TIRE COMPOUND" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Mascaramento legal:** o atlas original de emblemas (`Carbadges_misc_U`, 1024²) continha ~80–100 emblemas paródicos/realistas de terceiros (Bolt, Dumont, Quicksilver, FIDA, Fobello, Lasley, Wolfsburg, Boxer, Burzum, Sieger, Toro Bravo, Koromo, Datto etc.) não usados pelo carro (98,4% do atlas) — foram zerados mantendo só os retângulos usados. O atlas de placas (STEELHAVEN, TEXAS, MICHIGAN etc.) também foi mascarado. Arquivo final: `public/models/thunderbolt_96.glb` (~1,65 MB, texturas WebP, geometria quantizada).
- **Geração do asset:** pipeline em `scripts/build_thunderbolt_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
