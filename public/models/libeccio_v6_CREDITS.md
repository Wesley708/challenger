# Libeccio V6 '91 (asset 3D) — créditos e licença

- **Modelo original:** "Libeccio V6 '91 - Low poly model" por **Daniel Zhabotinsky** (14.025 faces segundo a API do Sketchfab; o GLB exportado tem 14.010 triângulos)
  - Fonte: https://sketchfab.com/3d-models/libeccio-v6-91-low-poly-model-2e14302c06b546b0821af441da718b68
  - Perfil do autor: https://sketchfab.com/DanielZhabotinsky
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").
  - O autor também declara na página do modelo: "I unconditionally give you permission to use this model at your discretion, modify it or implement it into a digital product. Use the model as you see fit and have a nice day."

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Libeccio V6 '91 - Low poly model" by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky), licensed under CC BY 4.0.
- **Descrição do autor:** "Low poly inspired by modern classic VDub with Spoked sport rims and lowered stance. The model has been updated. Minor improvements, as far as the original geometry allows. Use the model as you see fit and have a nice day."
- **Sobre o veículo:** design fictício estilo GTA — cupê esportivo dos anos 90 inspirado em "modern classic VDub" (alemão rebaixado, com rodas de aro esportivo raiado; tags do autor: "vdub", "vr6", "tuned", "sportscar"), sem nome nem logotipo de montadora real. No jogo o carro aparece como "Libeccio V6 '91".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Libeccio_Root`, `BodyShell`, suspensão, direção e rodas), normalização para ~4,2 m de comprimento, centralização, união das peças estáticas na carroceria, separação dos materiais de luzes (farol, freio, seta e ré — no original todas as lâmpadas dividem um único material opaco sem emissivo), mascaramento dos atlas de emblemas e de placa mantendo apenas o que o carro usa (o restante do atlas original, com dezenas de marcas reais e paródicas de terceiros em área não usada, e as placas de outros estados não usadas, são removidos), texturas em WebP e geometria quantizada.
- **Emblemas e textos visíveis:** no original, emblema redondo "WOLFSBURG" com chevrons (dianteiro e traseiro), wordmark cromado "WOLFSBURG" (traseira, lado esquerdo) e letras cromadas "LIBECCIO" (traseira, lado direito); placa traseira "DMV / California / X 1031" com caracteres "WDBVR61" (pastiche genérico de placa dos EUA, numeração fictícia); pneus "KAMASTONE SPECIAL / SP TIRE COMPOUND / TCS SERIES TIRE / 225/50R16" (marca fictícia). "Wolfsburg" é o nome de uma cidade alemã (sede da Volkswagen) usado como selo decorativo do autor — o emblema redondo com chevrons não é o logotipo da Volkswagen e nenhum logotipo de montadora real é renderizado no carro. *Conteúdo conferido por rasterização das UVs do modelo original; resultado final do mascaramento a confirmar após o build.*
- **Geração do asset:** pipeline em `scripts/build_libeccio_glb.py` + `gltf-transform` (webp, quantize, prune), com o GLB final em `public/models/libeccio_v6.glb`. *(Pipeline e GLB final ainda não presentes no repositório na data desta ficha — ver `/tmp/opencode/car_libeccio_audit.md`.)*

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
