#!/usr/bin/env python3
"""
Adapts the Blender-made `carro_rally.glb` into a Babylon.js-ready rigged vehicle GLB at
`public/models/carro_rally.glb`.

Transformations performed:
  1. Rotates the entire car 180 deg around +Y so Blender's +Y forward becomes Babylon's +Z
     forward (front wheels/headlights at +Z, exhaust/taillights at -Z, left side at +X).
  2. Splits the headlight and taillight primitives into dedicated meshes/materials
     (`HeadlightLamps` / `Lamp_Headlight_Rally` and `TaillightLamps` / `Lamp_Taillight_Rally`)
     so the game can toggle lights and brake glow independently.
  3. Builds the standard vehicle hierarchy expected by `extractCarRig`:
       Carro_Rally_Root
         BodyShell -> Carro_Corpo, HeadlightLamps, TaillightLamps
         Suspension_{FL,FR} -> SteerKnuckle_{FL,FR} -> Wheel_{FL,FR}
         Suspension_{RL,RR} -> Wheel_{RL,RR}
  4. Mirrors the wheel mesh by rotation (not negative scale) for the left side so both left and
     right wheels spin around their local X axis with their rims facing outboard.
"""

from __future__ import annotations

import copy
import json
import math
import os
import struct
import sys
from typing import Any, Dict, List, Sequence, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(SCRIPT_DIR)
SRC_GLB_PATH = os.path.normpath(os.path.join(ROOT_DIR, "..", "carro_rally.glb"))
OUT_GLB_PATH = os.path.join(ROOT_DIR, "public", "models", "carro_rally.glb")

COMP_FMT = {
    5120: ("b", 1),
    5121: ("B", 1),
    5122: ("h", 2),
    5123: ("H", 2),
    5125: ("I", 4),
    5126: ("f", 4),
}
TYPE_COUNT = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_glb(path: str) -> Tuple[Dict[str, Any], bytes]:
    with open(path, "rb") as f:
        data = f.read()
    magic, version, total = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67:
        raise ValueError(f"Not a GLB file: {path}")
    if version != 2:
        raise ValueError(f"Unsupported GLB version {version}")
    offset = 12
    json_chunk = None
    bin_chunk = b""
    while offset < total:
        chunk_len, chunk_type = struct.unpack_from("<II", data, offset)
        offset += 8
        chunk = data[offset : offset + chunk_len]
        offset += chunk_len
        if chunk_type == 0x4E4F534A:
            json_chunk = json.loads(chunk.decode("utf-8"))
        elif chunk_type == 0x004E4942:
            bin_chunk = chunk
    if json_chunk is None:
        raise ValueError("Missing JSON chunk in GLB")
    return json_chunk, bin_chunk


def write_glb(path: str, gltf: Dict[str, Any], binary: bytes) -> None:
    json_bytes = json.dumps(gltf, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * json_pad
    bin_pad = (4 - (len(binary) % 4)) % 4
    bin_bytes = binary + b"\x00" * bin_pad
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_bytes), 0x004E4942))
        f.write(bin_bytes)


def read_accessor(gltf: Dict[str, Any], binary: bytes, idx: int) -> List[Any]:
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    comp = acc["componentType"]
    ncomp = TYPE_COUNT[acc["type"]]
    fmt, size = COMP_FMT[comp]
    count = acc["count"]
    stride = bv.get("byteStride", ncomp * size)
    base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    out: List[Any] = []
    for i in range(count):
        vals = struct.unpack_from("<" + fmt * ncomp, binary, base + i * stride)
        out.append(vals[0] if ncomp == 1 else list(vals))
    return out


class Builder:
    def __init__(self) -> None:
        self.buffer = bytearray()
        self.buffer_views: List[Dict[str, Any]] = []
        self.accessors: List[Dict[str, Any]] = []

    def add_accessor(
        self,
        data: Sequence[Any],
        acc_type: str,
        comp_type: int,
        target: int | None = None,
        with_minmax: bool = False,
    ) -> int:
        fmt, size = COMP_FMT[comp_type]
        ncomp = TYPE_COUNT[acc_type]
        if acc_type == "SCALAR":
            flat = list(data)
            raw = struct.pack("<" + fmt * len(flat), *flat)
        else:
            flat = [v for item in data for v in item]
            raw = struct.pack("<" + fmt * len(flat), *flat)
        while len(self.buffer) % 4 != 0:
            self.buffer.append(0)
        byte_offset = len(self.buffer)
        self.buffer.extend(raw)
        bv: Dict[str, Any] = {
            "buffer": 0,
            "byteOffset": byte_offset,
            "byteLength": len(raw),
        }
        if target is not None:
            bv["target"] = target
        self.buffer_views.append(bv)
        acc: Dict[str, Any] = {
            "bufferView": len(self.buffer_views) - 1,
            "componentType": comp_type,
            "count": len(data),
            "type": acc_type,
        }
        if with_minmax:
            if acc_type == "SCALAR":
                acc["min"] = [min(data)]
                acc["max"] = [max(data)]
            else:
                acc["min"] = [min(item[k] for item in data) for k in range(ncomp)]
                acc["max"] = [max(item[k] for item in data) for k in range(ncomp)]
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def add_primitive(
        self,
        src_prim: Dict[str, Any],
        gltf: Dict[str, Any],
        binary: bytes,
        transform=None,
        material_override: int | None = None,
    ) -> Dict[str, Any]:
        pos = read_accessor(gltf, binary, src_prim["attributes"]["POSITION"])
        nrm = read_accessor(gltf, binary, src_prim["attributes"]["NORMAL"])
        idx_accessor = gltf["accessors"][src_prim["indices"]]
        idx = read_accessor(gltf, binary, src_prim["indices"])
        if transform is not None:
            pos = [transform(p) for p in pos]
            nrm = [transform(n) for n in nrm]
        pos_acc = self.add_accessor(pos, "VEC3", 5126, 34962, with_minmax=True)
        nrm_acc = self.add_accessor(nrm, "VEC3", 5126, 34962)
        idx_comp = idx_accessor["componentType"]
        idx_acc = self.add_accessor(idx, "SCALAR", idx_comp, 34963)
        mat = material_override if material_override is not None else src_prim["material"]
        return {
            "attributes": {"POSITION": pos_acc, "NORMAL": nrm_acc},
            "indices": idx_acc,
            "material": mat,
        }


def rot180_y(v: Sequence[float]) -> List[float]:
    return [-v[0], v[1], -v[2]]


def find_material_index(materials: Sequence[Dict[str, Any]], *needles: str) -> int:
    for i, mat in enumerate(materials):
        name = (mat.get("name") or "").lower()
        if any(n in name for n in needles):
            return i
    raise ValueError(f"Material not found for {needles}")


def find_node_mesh(nodes: Sequence[Dict[str, Any]], exact_or_prefix: str, exact: bool = True) -> int:
    for node in nodes:
        name = node.get("name") or ""
        if (name == exact_or_prefix) if exact else name.startswith(exact_or_prefix):
            if "mesh" in node:
                return int(node["mesh"])
    raise ValueError(f"Node mesh not found for {exact_or_prefix}")


def main() -> None:
    src_path = sys.argv[1] if len(sys.argv) > 1 else SRC_GLB_PATH
    out_path = sys.argv[2] if len(sys.argv) > 2 else OUT_GLB_PATH
    gltf, binary = read_glb(src_path)
    meshes = gltf["meshes"]
    nodes = gltf["nodes"]
    materials = gltf["materials"]
    mat_headlight = find_material_index(materials, "farol", "headlight")
    mat_taillight = find_material_index(materials, "vermelho", "taillight")
    body_mesh_idx = find_node_mesh(nodes, "Carro_Corpo", exact=True)
    wheel_mesh_idx = find_node_mesh(nodes, "Roda_Dianteira_Dir", exact=True)
    src_body = meshes[body_mesh_idx]
    src_wheel = meshes[wheel_mesh_idx]

    # Wheel positions from the source Blender rig (Blender +X right, +Y front -> glTF z=-y).
    # After the 180 deg Y rotation: left = +X, front = +Z.
    WHEEL_HALF_TRACK = 0.792
    WHEEL_FRONT_Z = 1.34
    WHEEL_REAR_Z = -1.32
    WHEEL_Y = 0.34

    b = Builder()
    body_prims: List[Dict[str, Any]] = []
    headlight_prim = None
    taillight_prim = None
    for prim in src_body["primitives"]:
        mat_idx = prim["material"]
        if mat_idx == mat_headlight:
            headlight_prim = prim
        elif mat_idx == mat_taillight:
            taillight_prim = prim
        else:
            body_prims.append(b.add_primitive(prim, gltf, binary, rot180_y))
    if headlight_prim is None:
        raise ValueError("Headlight primitive not found")
    if taillight_prim is None:
        raise ValueError("Taillight primitive not found")
    hl_prim = b.add_primitive(headlight_prim, gltf, binary, rot180_y)
    tl_prim = b.add_primitive(taillight_prim, gltf, binary, rot180_y)

    # Right-side wheels sit at -X after the 180 deg rotation, so their rim must face -X:
    # apply rot180_y to the wheel geometry. Left-side wheels use the original +X-facing mesh.
    wheel_r_prims = [b.add_primitive(p, gltf, binary, rot180_y) for p in src_wheel["primitives"]]
    wheel_l_prims = [b.add_primitive(p, gltf, binary, None) for p in src_wheel["primitives"]]

    out_materials = copy.deepcopy(materials)
    # Headlight material
    hl = out_materials[mat_headlight]
    hl["name"] = "Lamp_Headlight_Rally"
    hl["pbrMetallicRoughness"] = {
        "baseColorFactor": [0.86, 0.9, 0.95, 1.0],
        "metallicFactor": 0.25,
        "roughnessFactor": 0.08,
    }
    hl["emissiveFactor"] = [0.55, 0.50, 0.40]
    hl["extensions"] = {"KHR_materials_clearcoat": {"clearcoatFactor": 0.9, "clearcoatRoughnessFactor": 0.04}}
    # Taillight material
    tl = out_materials[mat_taillight]
    tl["name"] = "Lamp_Taillight_Rally"
    tl["pbrMetallicRoughness"] = {
        "baseColorFactor": [0.36, 0.02, 0.012, 1.0],
        "metallicFactor": 0.15,
        "roughnessFactor": 0.16,
    }
    tl["emissiveFactor"] = [0.45, 0.015, 0.008]
    tl["extensions"] = {"KHR_materials_clearcoat": {"clearcoatFactor": 0.85, "clearcoatRoughnessFactor": 0.04}}

    out_meshes = [
        {"name": "Carro_Corpo_Mesh", "primitives": body_prims},
        {"name": "HeadlightLamps_Mesh", "primitives": [hl_prim]},
        {"name": "TaillightLamps_Mesh", "primitives": [tl_prim]},
        {"name": "Wheel_R_Mesh", "primitives": wheel_r_prims},
        {"name": "Wheel_L_Mesh", "primitives": wheel_l_prims},
    ]

    # Node indices
    N_BODY_SHELL = 0
    N_BODY_MESH = 1
    N_HEADLIGHT = 2
    N_TAILLIGHT = 3
    N_SUSP_FL = 4
    N_KNUCKLE_FL = 5
    N_WHEEL_FL = 6
    N_SUSP_FR = 7
    N_KNUCKLE_FR = 8
    N_WHEEL_FR = 9
    N_SUSP_RL = 10
    N_WHEEL_RL = 11
    N_SUSP_RR = 12
    N_WHEEL_RR = 13
    N_ROOT = 14

    nodes: List[Dict[str, Any]] = [
        {"name": "BodyShell", "children": [N_BODY_MESH, N_HEADLIGHT, N_TAILLIGHT]},
        {"name": "Carro_Corpo", "mesh": 0},
        {"name": "HeadlightLamps", "mesh": 1},
        {"name": "TaillightLamps", "mesh": 2},
        {
            "name": "Suspension_FL",
            "translation": [WHEEL_HALF_TRACK, WHEEL_Y, WHEEL_FRONT_Z],
            "children": [N_KNUCKLE_FL],
        },
        {"name": "SteerKnuckle_FL", "children": [N_WHEEL_FL]},
        {"name": "Wheel_FL", "mesh": 4},
        {
            "name": "Suspension_FR",
            "translation": [-WHEEL_HALF_TRACK, WHEEL_Y, WHEEL_FRONT_Z],
            "children": [N_KNUCKLE_FR],
        },
        {"name": "SteerKnuckle_FR", "children": [N_WHEEL_FR]},
        {"name": "Wheel_FR", "mesh": 3},
        {
            "name": "Suspension_RL",
            "translation": [WHEEL_HALF_TRACK, WHEEL_Y, WHEEL_REAR_Z],
            "children": [N_WHEEL_RL],
        },
        {"name": "Wheel_RL", "mesh": 4},
        {
            "name": "Suspension_RR",
            "translation": [-WHEEL_HALF_TRACK, WHEEL_Y, WHEEL_REAR_Z],
            "children": [N_WHEEL_RR],
        },
        {"name": "Wheel_RR", "mesh": 3},
        {
            "name": "Carro_Rally_Root",
            "children": [N_BODY_SHELL, N_SUSP_FL, N_SUSP_FR, N_SUSP_RL, N_SUSP_RR],
        },
    ]

    out = {
        "asset": {
            "version": "2.0",
            "generator": "carro_rally rig adapter (Blender GLB -> Babylon.js vehicle rig)",
        },
        "scene": 0,
        "scenes": [{"name": "Carro_Rally_Scene", "nodes": [N_ROOT]}],
        "nodes": nodes,
        "meshes": out_meshes,
        "materials": out_materials,
        "accessors": b.accessors,
        "bufferViews": b.buffer_views,
        "buffers": [{"byteLength": len(b.buffer)}],
        "extensionsUsed": ["KHR_materials_clearcoat"],
    }
    write_glb(out_path, out, bytes(b.buffer))
    print(f"Wrote rigged rally car GLB: {out_path} ({os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    main()
