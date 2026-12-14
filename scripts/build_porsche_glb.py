#!/usr/bin/env python3
"""
Converts porshe/porsche_911_lowpoly.obj into a rigged Babylon-compatible glTF 2.0 binary
at public/models/porsche_911.glb.

Node hierarchy produced:
  Porsche_911_Root
    ├── BodyShell
    │     ├── CarBody_Main         (Body_Silver)
    │     ├── Exterior_Trim        (Trim_Black)
    │     ├── Cabin_Glass          (Glass_Tinted)
    │     ├── HeadlightLamps       (Headlight_Glass)
    │     ├── TaillightLamps       (Taillight_Red)
    │     └── ExhaustTips          (Rim_Gunmetal with z < -1.65)
    ├── Suspension_FL              [0.775, 0.335, 1.300]
    │     └── SteerKnuckle_FL
    │           ├── BrakeCaliper_FL
    │           └── Wheel_FL
    │                 ├── Wheel_FL_Tire
    │                 └── Wheel_FL_Rim
    ├── Suspension_FR              [-0.775, 0.335, 1.300]
    │     └── SteerKnuckle_FR
    │           ├── BrakeCaliper_FR
    │           └── Wheel_FR
    │                 ├── Wheel_FR_Tire
    │                 └── Wheel_FR_Rim
    ├── Suspension_RL              [0.785, 0.345, -1.150]
    │     ├── BrakeCaliper_RL
    │     └── Wheel_RL
    │           ├── Wheel_RL_Tire
    │           └── Wheel_RL_Rim
    └── Suspension_RR              [-0.785, 0.345, -1.150]
          ├── BrakeCaliper_RR
          └── Wheel_RR
                ├── Wheel_RR_Tire
                └── Wheel_RR_Rim
"""

from __future__ import annotations

import json
import math
import os
import struct
from collections import defaultdict
from typing import Dict, List, Tuple

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OBJ_PATH = os.path.join(ROOT_DIR, "porshe", "porsche_911_lowpoly.obj")
OUT_GLB_PATH = os.path.join(ROOT_DIR, "public", "models", "porsche_911.glb")

# Shift model down by 5 mm so lowest tire tread rests cleanly at Y = 0.000
Y_OFFSET = -0.005

WHEEL_CENTERS: Dict[str, Tuple[float, float, float]] = {
    "FL": (0.775, 0.335, 1.300),
    "FR": (-0.775, 0.335, 1.300),
    "RL": (0.785, 0.345, -1.150),
    "RR": (-0.785, 0.345, -1.150),
}


def srgb_to_linear(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def vec_sub(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> Tuple[float, float, float]:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def vec_cross(a: Tuple[float, float, float], b: Tuple[float, float, float]) -> Tuple[float, float, float]:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def vec_norm(v: Tuple[float, float, float]) -> Tuple[float, float, float]:
    length = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    if length < 1e-12:
        return (0.0, 1.0, 0.0)
    return (v[0] / length, v[1] / length, v[2] / length)


def parse_obj(path: str):
    verts: List[Tuple[float, float, float]] = []
    normals: List[Tuple[float, float, float]] = []
    faces_by_mat: Dict[str, List[List[Tuple[int, int | None]]]] = defaultdict(list)
    cur_mat = "Body_Silver"

    with open(path, "r", encoding="utf-8") as f:
        for raw_line in f:
            parts = raw_line.strip().split()
            if not parts:
                continue
            tag = parts[0]
            if tag == "v":
                verts.append((float(parts[1]), float(parts[2]) + Y_OFFSET, float(parts[3])))
            elif tag == "vn":
                normals.append((float(parts[1]), float(parts[2]), float(parts[3])))
            elif tag == "usemtl":
                cur_mat = parts[1]
            elif tag == "f":
                face_pts: List[Tuple[int, int | None]] = []
                for tok in parts[1:]:
                    sp = tok.split("/")
                    vi = int(sp[0]) - 1
                    ni = int(sp[2]) - 1 if len(sp) > 2 and sp[2] else None
                    face_pts.append((vi, ni))
                # Fan-triangulate if any polygon has >3 vertices
                for k in range(1, len(face_pts) - 1):
                    faces_by_mat[cur_mat].append([face_pts[0], face_pts[k], face_pts[k + 1]])

    return verts, normals, faces_by_mat


def classify_quadrant(cx: float, cz: float) -> str:
    if cx >= 0.0 and cz >= 0.0:
        return "FL"
    if cx < 0.0 and cz >= 0.0:
        return "FR"
    if cx >= 0.0 and cz < 0.0:
        return "RL"
    return "RR"


def build_mesh_geometry(
    tris: List[List[Tuple[int, int | None]]],
    verts: List[Tuple[float, float, float]],
    origin_offset: Tuple[float, float, float] = (0.0, 0.0, 0.0),
):
    positions: List[Tuple[float, float, float]] = []
    out_normals: List[Tuple[float, float, float]] = []
    indices: List[int] = []

    ox, oy, oz = origin_offset
    min_v = [float("inf"), float("inf"), float("inf")]
    max_v = [float("-inf"), float("-inf"), float("-inf")]

    for tri in tris:
        p0 = verts[tri[0][0]]
        p1 = verts[tri[1][0]]
        p2 = verts[tri[2][0]]

        fn = vec_norm(vec_cross(vec_sub(p1, p0), vec_sub(p2, p0)))
        base_idx = len(positions)
        for p in (p0, p1, p2):
            lx = p[0] - ox
            ly = p[1] - oy
            lz = p[2] - oz
            positions.append((lx, ly, lz))
            out_normals.append(fn)
            if lx < min_v[0]:
                min_v[0] = lx
            if ly < min_v[1]:
                min_v[1] = ly
            if lz < min_v[2]:
                min_v[2] = lz
            if lx > max_v[0]:
                max_v[0] = lx
            if ly > max_v[1]:
                max_v[1] = ly
            if lz > max_v[2]:
                max_v[2] = lz
        indices.extend((base_idx, base_idx + 1, base_idx + 2))

    return positions, out_normals, indices, min_v, max_v


def pad4(buf: bytearray) -> None:
    rem = len(buf) % 4
    if rem:
        buf.extend(b"\x00" * (4 - rem))


def main() -> None:
    verts, _normals, faces_by_mat = parse_obj(OBJ_PATH)

    # Split wheel/caliper/exhaust parts cleanly
    rim_exhaust_tris = []
    wheel_tire_quads: Dict[str, List] = defaultdict(list)
    wheel_rim_quads: Dict[str, List] = defaultdict(list)
    caliper_quads: Dict[str, List] = defaultdict(list)

    for tri in faces_by_mat["Rim_Gunmetal"]:
        zs = [verts[vi][2] for vi, _ in tri]
        if max(zs) < -1.65:
            rim_exhaust_tris.append(tri)
        else:
            cx = sum(verts[vi][0] for vi, _ in tri) / 3.0
            cz = sum(verts[vi][2] for vi, _ in tri) / 3.0
            wheel_rim_quads[classify_quadrant(cx, cz)].append(tri)

    for tri in faces_by_mat["Tire_Rubber"]:
        cx = sum(verts[vi][0] for vi, _ in tri) / 3.0
        cz = sum(verts[vi][2] for vi, _ in tri) / 3.0
        wheel_tire_quads[classify_quadrant(cx, cz)].append(tri)

    for tri in faces_by_mat["Brake_Red"]:
        cx = sum(verts[vi][0] for vi, _ in tri) / 3.0
        cz = sum(verts[vi][2] for vi, _ in tri) / 3.0
        caliper_quads[classify_quadrant(cx, cz)].append(tri)

    # Materials (sRGB converted to linear for glTF 2.0)
    materials = [
        {
            "name": "CarPaint_PorscheSilver",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [
                    round(srgb_to_linear(0.72), 4),
                    round(srgb_to_linear(0.75), 4),
                    round(srgb_to_linear(0.79), 4),
                    1.0,
                ],
                "metallicFactor": 0.34,
                "roughnessFactor": 0.25,
            },
        },
        {
            "name": "Trim_GlossBlack",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.0056, 0.0065, 0.0091, 1.0],
                "metallicFactor": 0.22,
                "roughnessFactor": 0.14,
            },
        },
        {
            "name": "Cabin_Glass_Smoked",
            "doubleSided": True,
            "alphaMode": "BLEND",
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.003, 0.004, 0.006, 0.84],
                "metallicFactor": 0.08,
                "roughnessFactor": 0.10,
            },
        },
        {
            "name": "Lamp_Headlight",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.95, 0.97, 1.0, 1.0],
                "metallicFactor": 0.04,
                "roughnessFactor": 0.10,
            },
            "emissiveFactor": [0.95, 0.98, 1.0],
            "extensions": {
                "KHR_materials_emissive_strength": {"emissiveStrength": 1.45}
            },
        },
        {
            "name": "Lamp_Taillight",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.35, 0.004, 0.002, 1.0],
                "metallicFactor": 0.04,
                "roughnessFactor": 0.14,
            },
            "emissiveFactor": [1.0, 0.02, 0.01],
            "extensions": {
                "KHR_materials_emissive_strength": {"emissiveStrength": 1.40}
            },
        },
        {
            "name": "Exhaust_HeatSteel",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.42, 0.40, 0.39, 1.0],
                "metallicFactor": 0.88,
                "roughnessFactor": 0.26,
            },
        },
        {
            "name": "Tire_Rubber",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.022, 0.024, 0.029, 1.0],
                "metallicFactor": 0.02,
                "roughnessFactor": 0.84,
            },
        },
        {
            "name": "Wheel_PorscheGunmetal",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [
                    round(srgb_to_linear(0.32), 4),
                    round(srgb_to_linear(0.35), 4),
                    round(srgb_to_linear(0.39), 4),
                    1.0,
                ],
                "metallicFactor": 0.84,
                "roughnessFactor": 0.22,
            },
        },
        {
            "name": "Brake_CaliperRed",
            "doubleSided": True,
            "pbrMetallicRoughness": {
                "baseColorFactor": [0.72, 0.028, 0.025, 1.0],
                "metallicFactor": 0.34,
                "roughnessFactor": 0.26,
            },
        },
    ]
    mat_idx = {m["name"]: i for i, m in enumerate(materials)}

    bin_buf = bytearray()
    buffer_views: List[dict] = []
    accessors: List[dict] = []
    meshes: List[dict] = []

    def add_mesh(
        name: str,
        tris: List,
        material_name: str,
        origin_offset: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> int:
        pos, norm, idx, min_v, max_v = build_mesh_geometry(tris, verts, origin_offset)
        v_count = len(pos)
        i_count = len(idx)

        pad4(bin_buf)
        pos_offset = len(bin_buf)
        for p in pos:
            bin_buf.extend(struct.pack("<fff", *p))
        pos_bv = len(buffer_views)
        buffer_views.append(
            {
                "buffer": 0,
                "byteOffset": pos_offset,
                "byteLength": v_count * 12,
                "target": 34962,  # ARRAY_BUFFER
            }
        )
        pos_acc = len(accessors)
        accessors.append(
            {
                "bufferView": pos_bv,
                "componentType": 5126,  # FLOAT
                "count": v_count,
                "type": "VEC3",
                "min": [round(min_v[0], 6), round(min_v[1], 6), round(min_v[2], 6)],
                "max": [round(max_v[0], 6), round(max_v[1], 6), round(max_v[2], 6)],
            }
        )

        pad4(bin_buf)
        norm_offset = len(bin_buf)
        for n in norm:
            bin_buf.extend(struct.pack("<fff", *n))
        norm_bv = len(buffer_views)
        buffer_views.append(
            {
                "buffer": 0,
                "byteOffset": norm_offset,
                "byteLength": v_count * 12,
                "target": 34962,
            }
        )
        norm_acc = len(accessors)
        accessors.append(
            {
                "bufferView": norm_bv,
                "componentType": 5126,
                "count": v_count,
                "type": "VEC3",
            }
        )

        pad4(bin_buf)
        idx_offset = len(bin_buf)
        use_u16 = v_count <= 65535
        fmt = "<H" if use_u16 else "<I"
        comp_type = 5123 if use_u16 else 5125
        for ii in idx:
            bin_buf.extend(struct.pack(fmt, ii))
        idx_bv = len(buffer_views)
        buffer_views.append(
            {
                "buffer": 0,
                "byteOffset": idx_offset,
                "byteLength": i_count * (2 if use_u16 else 4),
                "target": 34963,  # ELEMENT_ARRAY_BUFFER
            }
        )
        idx_acc = len(accessors)
        accessors.append(
            {
                "bufferView": idx_bv,
                "componentType": comp_type,
                "count": i_count,
                "type": "SCALAR",
            }
        )

        m_id = len(meshes)
        meshes.append(
            {
                "name": name,
                "primitives": [
                    {
                        "attributes": {"POSITION": pos_acc, "NORMAL": norm_acc},
                        "indices": idx_acc,
                        "material": mat_idx[material_name],
                        "mode": 4,
                    }
                ],
            }
        )
        return m_id

    nodes: List[dict] = []

    def add_node(
        name: str,
        mesh: int | None = None,
        translation: Tuple[float, float, float] | None = None,
        children: List[int] | None = None,
    ) -> int:
        idx = len(nodes)
        node: dict = {"name": name}
        if translation is not None:
            node["translation"] = [round(translation[0], 5), round(translation[1], 5), round(translation[2], 5)]
        if mesh is not None:
            node["mesh"] = mesh
        if children:
            node["children"] = children
        nodes.append(node)
        return idx

    # BodyShell & child meshes
    body_children = [
        add_node("CarBody_Main", mesh=add_mesh("CarBody_Main", faces_by_mat["Body_Silver"], "CarPaint_PorscheSilver")),
        add_node("Exterior_Trim", mesh=add_mesh("Exterior_Trim", faces_by_mat["Trim_Black"], "Trim_GlossBlack")),
        add_node("Cabin_Glass", mesh=add_mesh("Cabin_Glass", faces_by_mat["Glass_Tinted"], "Cabin_Glass_Smoked")),
        add_node("HeadlightLamps", mesh=add_mesh("HeadlightLamps", faces_by_mat["Headlight_Glass"], "Lamp_Headlight")),
        add_node("TaillightLamps", mesh=add_mesh("TaillightLamps", faces_by_mat["Taillight_Red"], "Lamp_Taillight")),
        add_node("ExhaustTips", mesh=add_mesh("ExhaustTips", rim_exhaust_tris, "Exhaust_HeatSteel")),
    ]
    body_shell_idx = add_node("BodyShell", children=body_children)

    # Suspension + Steering + Wheels
    susp_nodes: List[int] = []
    for tag in ("FL", "FR", "RL", "RR"):
        center = WHEEL_CENTERS[tag]
        tire_mesh = add_mesh(f"Wheel_{tag}_Tire", wheel_tire_quads[tag], "Tire_Rubber", center)
        rim_mesh = add_mesh(f"Wheel_{tag}_Rim", wheel_rim_quads[tag], "Wheel_PorscheGunmetal", center)
        caliper_mesh = add_mesh(f"BrakeCaliper_{tag}", caliper_quads[tag], "Brake_CaliperRed", center)

        tire_node = add_node(f"Wheel_{tag}_Tire", mesh=tire_mesh)
        rim_node = add_node(f"Wheel_{tag}_Rim", mesh=rim_mesh)
        wheel_node = add_node(f"Wheel_{tag}", children=[tire_node, rim_node])
        caliper_node = add_node(f"BrakeCaliper_{tag}", mesh=caliper_mesh)

        if tag in ("FL", "FR"):
            knuckle_node = add_node(f"SteerKnuckle_{tag}", children=[caliper_node, wheel_node])
            susp_node = add_node(f"Suspension_{tag}", translation=center, children=[knuckle_node])
        else:
            susp_node = add_node(f"Suspension_{tag}", translation=center, children=[caliper_node, wheel_node])
        susp_nodes.append(susp_node)

    root_idx = add_node("Porsche_911_Root", children=[body_shell_idx, *susp_nodes])

    pad4(bin_buf)
    gltf = {
        "asset": {
            "version": "2.0",
            "generator": "scripts/build_porsche_glb.py",
        },
        "extensionsUsed": ["KHR_materials_emissive_strength"],
        "scene": 0,
        "scenes": [{"name": "Porsche_911_Scene", "nodes": [root_idx]}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }

    json_bytes = bytearray(json.dumps(gltf, separators=(",", ":")).encode("utf-8"))
    while len(json_bytes) % 4 != 0:
        json_bytes.extend(b" ")

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)

    os.makedirs(os.path.dirname(OUT_GLB_PATH), exist_ok=True)
    with open(OUT_GLB_PATH, "wb") as out_f:
        out_f.write(struct.pack("<4sII", b"glTF", 2, total_len))
        out_f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))  # JSON
        out_f.write(json_bytes)
        out_f.write(struct.pack("<II", len(bin_buf), 0x004E4942))  # BIN
        out_f.write(bin_buf)

    print(
        f"Wrote {OUT_GLB_PATH} ({total_len} bytes): "
        f"{len(nodes)} nodes, {len(meshes)} meshes, {len(materials)} materials"
    )


if __name__ == "__main__":
    main()
