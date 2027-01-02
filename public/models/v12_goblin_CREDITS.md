# V12 Goblin (asset 3D) — créditos e licença

- **Modelo original:** "Fictional supercar - V12 Goblin" por **ollitei (Olli Teittinen)** (86.623 faces)
  - Fonte: https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786
  - Perfil do autor: https://sketchfab.com/ollitei
- **Licença:** Creative Commons Atribuição 4.0 Internacional (CC BY 4.0)
  - https://creativecommons.org/licenses/by/4.0/deed.pt-br
  - A API do Sketchfab confirma a licença "CC Attribution" ("Author must be credited. Commercial use is allowed.").

- **Crédito obrigatório (exibir nos créditos do jogo):**
  - "Fictional supercar - V12 Goblin" by ollitei (Olli Teittinen) (https://sketchfab.com/ollitei), licensed under CC BY 4.0.
- **Descrição do autor:** "A fictional car design project created some time in 2012. Unique exterior. No interior." — projeto de design automotivo fictício (conceito), sem interior modelado.
- **Sobre o veículo:** design 100% original e fictício de supercarro V12 (conceito "V12 Goblin", 2012), sem marca de montadora real. No jogo o carro aparece como "V12 Goblin".
- **Adaptações feitas para o jogo:** conversão do GLB original para o rig do jogo (raiz `Goblin_Root`, `BodyShell`, suspensão, direção e rodas), normalização para 4,35 m, centralização, nivelamento da cambagem embutida das rodas, remoção da sombra blob, separação das lentes de farol/lanterna/setas em materiais emissivos próprios, redução de malha para ~41,5 mil triângulos (decimação das malhas densas), conversão do material spec-gloss para PBR metallic-roughness pintando o verde da pintura no atlas de cor base e texturas em WebP (GLB final ≈1,64 MB).
- **Emblemas e textos visíveis:** placa "G08-L1N" (leetspeak de GOBLIN) com "NEW YORK / EMPIRE STATE" e a URI do autor "ollitei20.deviantart.com"; emblema de cobra/olhos amarelo nos cubos das rodas e medalhão dourado nas pinças de freio (fictícios, do próprio autor); pneus com textos genéricos "STREAMSIDE / 245/35 R22 / TREADWEAR 220". Nenhuma marca real de terceiros aparece no modelo; a auditoria não encontrou marcas de montadora, pneu ou patrocinador reais.
- **Geração do asset:** pipeline em `scripts/build_goblin_glb.py` + `gltf-transform` (webp, quantize, prune).

Projeto independente, sem afiliação com montadoras. Marcas e nomes de modelos citados pertencem a seus respectivos titulares.
