#!/usr/bin/env python3
"""
Gera a máscara UV (`scripts/fusca_glass_mask.png`) que identifica a região de vidro
dentro do atlas `material_1_baseColor.png` do Compacto Clássico 1600 (soujagah, CC BY 4.0).

Como funciona:
  - Os vidros foram pintados no atlas com um azul-acinzentado claro (~160, 197, 220),
    mas com rachaduras/sujeira no meio. Selecionamos os pixels azulados e aplicamos
    um fechamento morfológico (dilatação + erosão, kernel 35 px no atlas 1200x1200)
    para preencher as rachaduras e obter as ilhas de vidro contínuas.
  - O resultado é salvo em 400x400 (binário) e usado por `build_fusca_glb.py` para
    classificar as faces do corpo pelo UV e atribuir o material de vidro transparente.

Uso: python3 scripts/make_fusca_glass_mask.py
Requer: pillow, numpy
"""

from __future__ import annotations

import os

import numpy as np
from PIL import Image, ImageFilter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
SRC_TEX = "/home/wesley/fusca-3d/source/79853/textures/material_1_baseColor.png"
OUT_MASK = os.path.join(SCRIPT_DIR, "fusca_glass_mask.png")


def main() -> None:
    src = Image.open(SRC_TEX).convert("RGB")
    a = np.asarray(src).astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    blue = (b > r + 10) & (b > g + 3) & (b > 120) & (g > r + 4)
    mask = Image.fromarray((blue * 255).astype(np.uint8), mode="L")
    # Fecha rachaduras/sujeira dentro das ilhas de vidro (kernel 35 px em 1200x1200)
    closed = mask.filter(ImageFilter.MaxFilter(35)).filter(ImageFilter.MinFilter(35))
    small = closed.resize((400, 400), Image.Resampling.BOX)
    binary = small.point(lambda p: 255 if p >= 128 else 0)
    binary.save(OUT_MASK)
    print(f"Glass mask written: {OUT_MASK} ({int((np.asarray(binary) > 127).sum())} / {400 * 400} px)")


if __name__ == "__main__":
    main()
