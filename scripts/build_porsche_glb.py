#!/usr/bin/env python3
"""
Adapts porshe/free_1975_porsche_911_930_turbo.glb into a Babylon-compatible
rigged vehicle GLB at public/models/porsche_911.glb.

Operations performed cleanly via glTF node hierarchy & matrix rebasing
(preserving all original meshes, smooth normals, UVs, textures, and PBR maps):
  1. Removes the baked ground shadow quad (Plane.015_62 / Object_140).
  2. Uniformly scales by 0.90, grounds tire bottoms to Y = 0.000, and centers
     the wheelbase midpoint at Z = 0.000.
  3. Un-steers the pre-turned front wheels (-18.52 deg -> 0.00 deg) and places
     each wheel's exact geometric center at (0,0,0) under:
       Suspension_XX -> SteerKnuckle_XX (front) -> Wheel_XX -> Wheel_XX_Aligned
  4. Splits 930_lights into 930_Headlights (front) and 930_Taillights (rear)
     so headlight toggling and brake light brightening operate independently.
"""

from __future__ import annotations

import copy
import json
import math
import os
import struct
from typing import Dict, List, Tuple

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_GLB_PATH = os.path.join(ROOT_DIR, "porshe", "free_1975_porsche_911_930_turbo.glb")
OUT_GLB_PATH = os.path.join(ROOT_DIR, "public", "models", "porsche_911.glb")

SCALE = 0.90
RAW_MIN_Y = 0.0949
RAW_MID_Z = 0.3106  # (1.6031 + -0.9819) / 2

# Raw wheel hub pivot nodes in GLB
WHEEL_SPECS = [
    {"tag": "FL", "nodes": [87, 119], "center_raw": (0.8633, 0.4527, 1.6031), "front": True},
    {"tag": "FR", "nodes": [10], "center_raw": (-0.8633, 0.4527, 1.6031), "front": True},
    {"tag": "RL", "nodes": [116], "center_raw": (0.8831, 0.4527, -0.9819), "front": False},
    {"tag": "RR", "nodes": [7], "center_raw": (-0.8831, 0.4527, -0.9819), "front": False},
]

SHADOW_PLANE_NODE = 139
FRONT_LIGHT_NODES = {24, 97, 126, 130, 134}
REAR_LIGHT_NODES = {20, 22, 124, 132}


def mat_identity() -> List[float]:
    return [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]


def mat_mul(a: List[float], b: List[float]) -> List[float]:
    res = [0.0] * 16
    for c in range(4):
        for r in range(4):
            res[c * 4 + r] = sum(a[k * 4 + r] * b[c * 4 + k] for k in range(4))
    return res


def mat_translate(tx: float, ty: float, tz: float) -> List[float]:
    return [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, tx, ty, tz, 1.0]


def mat_scale(sx: float, sy: float, sz: float) -> List[float]:
    return [sx, 0.0, 0.0, 0.0, 0.0, sy, 0.0, 0.0, 0.0, 0.0, sz, 0.0, 0.0, 0.0, 0.0, 1.0]


def mat_rot_y(rad: float) -> List[float]:
    c = math.cos(rad)
    s = math.sin(rad)
    # Column-major right-handed rotation around +Y
    return [c, 0.0, -s, 0.0, 0.0, 1.0, 0.0, 0.0, s, 0.0, c, 0.0, 0.0, 0.0, 0.0, 1.0]


def quat_to_mat(q: List[float]) -> List[float]:
    x, y, z, w = q
    return [
        1.0 - 2.0 * (y * y + z * z),
        2.0 * (x * y + z * w),
        2.0 * (x * z - y * w),
        0.0,
        2.0 * (x * y - z * w),
        1.0 - 2.0 * (x * x + z * z),
        2.0 * (y * z + x * w),
        0.0,
        2.0 * (x * z + y * w),
        2.0 * (y * z - x * w),
        1.0 - 2.0 * (x * x + y * y),
        0.0,
        0.0,
        0.0,
        0.0,
        1.0,
    ]


def node_local_mat(node: dict) -> List[float]:
    if "matrix" in node:
        return [float(v) for v in node["matrix"]]
    m = mat_identity()
    if "scale" in node:
        sx, sy, sz = node["scale"]
        m = mat_mul(mat_scale(sx, sy, sz), m)
    if "rotation" in node:
        m = mat_mul(quat_to_mat(node["rotation"]), m)
    if "translation" in node:
        tx, ty, tz = node["translation"]
        m = mat_mul(mat_translate(tx, ty, tz), m)
    return m


def main() -> None:
    if not os.path.exists(SRC_GLB_PATH):
        from build_porsche_lowpoly import build_lowpoly_porsche_glb

        build_lowpoly_porsche_glb(OUT_GLB_PATH)
        return

    with open(SRC_GLB_PATH, "rb") as f:
        magic, version, _ = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2
        jlen, jtype = struct.unpack("<II", f.read(8))
        assert jtype == 0x4E4F534A
        gltf = json.loads(f.read(jlen).decode("utf-8"))
        blen, btype = struct.unpack("<II", f.read(8))
        assert btype == 0x004E4942
        bin_data = f.read(blen)

    nodes: List[dict] = gltf["nodes"]
    meshes: List[dict] = gltf["meshes"]
    materials: List[dict] = gltf["materials"]

    # Build parent map & world transforms of original scene
    parent_of: Dict[int, int] = {}
    for i, n in enumerate(nodes):
        for ch in n.get("children", []):
            parent_of[ch] = i

    def get_world_mat(ni: int) -> List[float]:
        chain: List[int] = []
        cur: int | None = ni
        while cur is not None:
            chain.append(cur)
            cur = parent_of.get(cur)
        m = mat_identity()
        for idx in reversed(chain):
            m = mat_mul(m, node_local_mat(nodes[idx]))
        return m

    # Split 930_lights material into HeadlightLamps and TaillightLamps materials
    lights_mat_idx = next(i for i, m in enumerate(materials) if m.get("name") == "930_lights")
    head_mat = copy.deepcopy(materials[lights_mat_idx])
    head_mat["name"] = "Lamp_Headlight_930"
    head_mat_idx = len(materials)
    materials.append(head_mat)

    tail_mat = copy.deepcopy(materials[lights_mat_idx])
    tail_mat["name"] = "Lamp_Taillight_930"
    tail_mat_idx = len(materials)
    materials.append(tail_mat)

    for ni in FRONT_LIGHT_NODES:
        m_idx = nodes[ni]["mesh"]
        meshes[m_idx] = copy.deepcopy(meshes[m_idx])
        for prim in meshes[m_idx]["primitives"]:
            if prim.get("material") == lights_mat_idx:
                prim["material"] = head_mat_idx
        nodes[ni]["name"] = f"HeadlightLamps_{ni}"

    for ni in REAR_LIGHT_NODES:
        m_idx = nodes[ni]["mesh"]
        meshes[m_idx] = copy.deepcopy(meshes[m_idx])
        for prim in meshes[m_idx]["primitives"]:
            if prim.get("material") == lights_mat_idx:
                prim["material"] = tail_mat_idx
        nodes[ni]["name"] = f"TaillightLamps_{ni}"

    # Ground + center + scale transform
    m_ground_scale = mat_mul(
        mat_scale(SCALE, SCALE, SCALE),
        mat_translate(0.0, -RAW_MIN_Y, -RAW_MID_Z),
    )

    # Detach shadow plane and wheels from GLTF_SceneRootNode (node 2)
    detach_set = {SHADOW_PLANE_NODE}
    for ws in WHEEL_SPECS:
        detach_set.update(ws["nodes"])
    nodes[2]["children"] = [c for c in nodes[2].get("children", []) if c not in detach_set]

    # Wrap original body tree (node 0: Sketchfab_model) in BodyTransform -> BodyShell
    body_xform_idx = len(nodes)
    nodes.append(
        {
            "name": "BodyTransform",
            "translation": [0.0, round(-RAW_MIN_Y * SCALE, 6), round(-RAW_MID_Z * SCALE, 6)],
            "scale": [SCALE, SCALE, SCALE],
            "children": [0],
        }
    )
    body_shell_idx = len(nodes)
    nodes.append(
        {
            "name": "BodyShell",
            "children": [body_xform_idx],
        }
    )

    # Build Suspension_XX -> (SteerKnuckle_XX) -> Wheel_XX -> aligned original wheel nodes
    susp_nodes: List[int] = []
    for ws in WHEEL_SPECS:
        tag = ws["tag"]
        cx_raw, cy_raw, cz_raw = ws["center_raw"]
        cx = cx_raw * SCALE
        cy = (cy_raw - RAW_MIN_Y) * SCALE
        cz = (cz_raw - RAW_MID_Z) * SCALE

        aligned_children: List[int] = []
        for raw_wheel_node_idx in ws["nodes"]:
            w_raw = get_world_mat(raw_wheel_node_idx)
            # Remove any Y steering rotation around the raw wheel hub origin
            ox, _, oz = w_raw[12], w_raw[13], w_raw[14]
            theta = math.atan2(-w_raw[2], w_raw[0])
            m_unsteer = mat_mul(
                mat_translate(ox, 0.0, oz),
                mat_mul(mat_rot_y(-theta), mat_translate(-ox, 0.0, -oz)),
            )
            m_final = mat_mul(
                mat_translate(-cx, -cy, -cz),
                mat_mul(m_ground_scale, mat_mul(m_unsteer, w_raw)),
            )

            # Create an aligned wrapper node holding the baked wheel children directly
            raw_children = nodes[raw_wheel_node_idx].get("children", [])
            align_idx = len(nodes)
            nodes.append(
                {
                    "name": f"Wheel_{tag}_Aligned_{raw_wheel_node_idx}",
                    "matrix": [round(v, 7) for v in m_final],
                    "children": raw_children,
                }
            )
            aligned_children.append(align_idx)

        wheel_idx = len(nodes)
        nodes.append({"name": f"Wheel_{tag}", "children": aligned_children})

        if ws["front"]:
            knuckle_idx = len(nodes)
            nodes.append({"name": f"SteerKnuckle_{tag}", "children": [wheel_idx]})
            susp_child = knuckle_idx
        else:
            susp_child = wheel_idx

        susp_idx = len(nodes)
        nodes.append(
            {
                "name": f"Suspension_{tag}",
                "translation": [round(cx, 5), round(cy, 5), round(cz, 5)],
                "children": [susp_child],
            }
        )
        susp_nodes.append(susp_idx)

    root_idx = len(nodes)
    nodes.append(
        {
            "name": "Porsche_930_Turbo_Root",
            "children": [body_shell_idx, *susp_nodes],
        }
    )

    gltf["scene"] = 0
    gltf["scenes"] = [{"name": "Porsche_930_Scene", "nodes": [root_idx]}]

    json_bytes = bytearray(json.dumps(gltf, separators=(",", ":")).encode("utf-8"))
    while len(json_bytes) % 4 != 0:
        json_bytes.extend(b" ")

    bin_padded = bytearray(bin_data)
    while len(bin_padded) % 4 != 0:
        bin_padded.extend(b"\x00")

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_padded)
    os.makedirs(os.path.dirname(OUT_GLB_PATH), exist_ok=True)
    with open(OUT_GLB_PATH, "wb") as out_f:
        out_f.write(struct.pack("<4sII", b"glTF", 2, total_len))
        out_f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        out_f.write(json_bytes)
        out_f.write(struct.pack("<II", len(bin_padded), 0x004E4942))
        out_f.write(bin_padded)

    print(f"Wrote {OUT_GLB_PATH} ({total_len} bytes, {len(nodes)} nodes, {len(materials)} materials)")


if __name__ == "__main__":
    main()
