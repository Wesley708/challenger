# Coupe '33 Hot Rod (asset 3D) — créditos e licença

- **Modelo original:** "Coupe '33 Hotrod #1 - Low poly model" por **Daniel Zhabotinsky** (17.573 faces)
  - Fonte: https://sketchfab.com/3d-models/coupe-33-hotrod-1-low-poly-model-1f00f875bd594469ad41e377585dc0fc
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O modelo está liberado para download no Sketchfab; a página e a API trazem apenas a descrição citada abaixo, sem a frase adicional de permissão incondicional presente em outros modelos do autor — valem os termos da CC BY 4.0.
- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Coupe '33 Hotrod #1 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "Inspired by the legendary and widely known '33 model."
- **Sobre o veículo:** design fictício estilo GTA — hot rod americano de 1933, vinho-escuro com chamas brancas e blower, sem nome nem logotipo de montadora real. No jogo o carro aparece como "Coupe '33 Hot Rod".
- **Adaptações feitas para o jogo:** conversão do modelo original para o rig do jogo (raiz `Hotrod_Root`, `BodyShell`, suspensão, direção e rodas), normalização para ~3,6–3,9 m, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol/lanterna de freio/seta/ré), mascaramento dos atlas de emblemas e de placa (mantido apenas o que o carro usa; o restante do atlas original foi removido), texturas em WebP e geometria quantizada.
- **Emblemas e textos visíveis:** letras cromadas "COUPE", numeral "8" e emblema "V" vermelho em triângulo cromado (formando "V8"), placa preta "HOTK1F3" com faixa "DMV / California / 98 37" (fictícia) e pneus "KAMASTONE SPECIAL / TCB SERIES TIRE / SP TIRE COMPOUND" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Mascaramento legal:** o atlas original de emblemas (`Carbadges_misc_U`, 1024²) continha ~70 emblemas paródicos/realistas de terceiros (FIDA, SIEGER, WOLFSBURG, ROYLER, DATTO, KOROMO, TOKY TOYS, Quicksilver, Apollo, Outback, Spirit, Boxer, Modena etc.) não usados pelo carro (99,3% do atlas) — foram zerados mantendo só os retângulos usados. O atlas de placas (STEELHAVEN, TEXAS, MICHIGAN etc.) também foi mascarado. Arquivo final: `public/models/coupe_33_hotrod.glb` (~1,62 MB, texturas WebP, geometria quantizada).
- **Geração do asset:** pipeline em `scripts/build_hotrod_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
