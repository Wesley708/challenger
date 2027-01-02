# Duntov '57 (asset 3D) — créditos e licença

- **Modelo original:** "Duntov '57 - Low poly model" por **Daniel Zhabotinsky** (18.212 faces)
  - Fonte: https://sketchfab.com/3d-models/duntov-57-low-poly-model-a6840c4f4b4b45ca805d0f76e809f042
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Duntov '57 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "A model inspired by the legendary American super coupes of the 50s." Em seguida o autor dá permissão incondicional de uso, modificação e incorporação em produto digital.
- **Sobre o veículo:** design fictício estilo GTA — cupê esportivo americano dos anos 50, inspirado nos lendários "super coupes" da época, pintado de vermelho com faixa lateral branca em "cove", sem nome nem logotipo de montadora real. No jogo o carro aparece como "Duntov '57".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Duntov_Root`, `BodyShell`, suspensão, direção e rodas `Wheel_FL` / `Wheel_FR` / `Wheel_RL` / `Wheel_RR` com pinças), normalização para ~4,3 m (o original mede ~4,54 m de comprimento), centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol, pisca/seta e lanterna de freio), mascaramento dos atlas de emblemas e de placa mantendo apenas o que o carro usa (o restante do atlas original, com dezenas de emblemas e placas de terceiros/paródicos em área não usada, foi removido), texturas em WebP e geometria quantizada.
- **Emblemas e textos visíveis:** wordmark "DUNTOV" em letras cromadas na grade frontal (fictício), emblema lateral "V8 / 283 CI" (fictício, cilindrada genérica) e placas dianteira e traseira "DNVC157" com faixas "DMV / California / 98 37" (pastiche genérico de placa dos EUA, numeração fictícia); pneus "KAMASTONE SPECIAL / SP TIRE COMPOUND / TCB SERIES TIRE" (fictícios). Nenhum nome ou logotipo de montadora real aparece renderizado no carro.
- **Mascaramento legal:** o atlas original de emblemas (`Carbadges_misc_U`, 1024²) contém dezenas de emblemas reais/paródicos de terceiros, mas o carro usa apenas 11 glifos da fileira de caracteres individuais (faixa v≈0,087–0,109), empregados em "DUNTOV", "V8" e "283 CI"; todo o resto do atlas é zerado no build. O atlas de placas (`Numberplates_Misk_U`, 512²) contém modelos de vários estados fictícios/paródicos ("STEELHEAVEN", "TEXAS", "MICHIGAN" etc.) e é mascarado mantendo apenas a placa preta "DNVC157 / DMV / California / 98 37" e seus elementos. A textura inferior (`UCB_BOTTOM`) não traz logotipo de marca visível.
- **Geração do asset:** pipeline em `scripts/build_duntov_glb.py` + `gltf-transform` (webp, quantize, prune); arquivo final `public/models/duntov_57.glb` (tamanho a confirmar após o build).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
