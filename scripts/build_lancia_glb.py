#!/usr/bin/env python3
"""
Adapts lancia/lancia_fulvia_rallye.glb into a Babylon-compatible
rigged vehicle GLB at public/models/lancia_fulvia.glb.

Operations performed:
  1. Removes studio ground/shadow/logo planes (ground, ground.001, Plane, Plane.003)
     along with their unused materials and textures.
  2. Strips unused TANGENT vertex attributes on materials that have no normalTexture
     to reduce GLB payload size cleanly with zero visual loss.
  3. Rotates +90 deg around +Y so -X (front) -> +Z (forward) and +Z (left) -> +X (left),
     scales by 1.04, grounds tire bottoms to Y = 0.000, and centers wheelbase at Z = 0.000.
  4. Splits merged rear wheels & brake rotors along Z = 0 into RL and RR, un-steers
     the pre-turned front wheels & front brake discs (+20.0 deg -> 0.00 deg), and
     builds the standard rigged hierarchy:
       Suspension_XX -> (SteerKnuckle_XX) -> Wheel_XX -> Wheel_XX_Aligned
  5. Splits 00_feux_int / 00_feux_ext into separate front Headlight and rear Taillight
     materials so headlight toggling and brake light brightening operate independently.
"""

from __future__ import annotations

import copy
import json
import math
import os
import struct
from typing import Dict, List, Optional, Tuple

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_GLB_PATH = os.path.join(ROOT_DIR, "lancia", "lancia_fulvia_rallye.glb")
OUT_GLB_PATH = os.path.join(ROOT_DIR, "public", "models", "lancia_fulvia.glb")

SCALE = 1.04
RAW_MIN_Y = -0.0195
RAW_MID_X = 0.0052  # midpoint of front (~ -1.1673) and rear (~ +1.1777) axles
FRONT_UNSTEER_RAD = math.radians(20.0)

# Nodes to remove from RootNode (node 2): ground planes, wheels, front brake discs, rear brake rotors
DETACH_FROM_ROOT = {228, 230, 234, 236, 188, 192, 195, 198, 200, 202, 152, 156, 158}

# Front vs rear light nodes
FRONT_LIGHT_INT_NODES = {5, 7, 9}
FRONT_LIGHT_EXT_NODES = {13, 15, 17}
REAR_LIGHT_INT_NODES = {3}
REAR_LIGHT_EXT_NODES = {19}

TYPE_COMP_COUNT = {
    "SCALAR": 1,
    "VEC2": 2,
    "VEC3": 3,
    "VEC4": 4,
    "MAT2": 4,
    "MAT3": 9,
    "MAT4": 16,
}
COMP_BYTE_SIZE = {
    5120: 1,  # BYTE
    5121: 1,  # UNSIGNED_BYTE
    5122: 2,  # SHORT
    5123: 2,  # UNSIGNED_SHORT
    5125: 4,  # UNSIGNED_INT
    5126: 4,  # FLOAT
}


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


def xform_point(m: List[float], p: Tuple[float, float, float]) -> Tuple[float, float, float]:
    x, y, z = p
    return (
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    )


def read_accessor_raw_bytes(
    gltf: dict, bin_data: bytes, acc_idx: int
) -> Tuple[bytes, int, dict]:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    comp_size = COMP_BYTE_SIZE[acc["componentType"]]
    num_comps = TYPE_COMP_COUNT[acc["type"]]
    elem_size = comp_size * num_comps
    count = acc["count"]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride", elem_size)
    if stride == elem_size:
        return bin_data[off : off + count * elem_size], elem_size, acc
    out = bytearray(count * elem_size)
    for i in range(count):
        src_start = off + i * stride
        out[i * elem_size : (i + 1) * elem_size] = bin_data[src_start : src_start + elem_size]
    return bytes(out), elem_size, acc


def split_mesh_by_world_z(
    gltf: dict,
    bin_data: bytearray,
    mesh_idx: int,
    world_mat: List[float],
    keep_positive_z: bool,
) -> Optional[int]:
    """Creates a new glTF mesh containing only triangles whose world-space Z centroid matches keep_positive_z."""
    src_mesh = gltf["meshes"][mesh_idx]
    new_prims: List[dict] = []

    for prim in src_mesh["primitives"]:
        pos_acc_idx = prim["attributes"]["POSITION"]
        pos_raw, pos_stride, pos_acc = read_accessor_raw_bytes(gltf, bin_data, pos_acc_idx)
        vert_count = pos_acc["count"]
        world_zs = [
            xform_point(world_mat, struct.unpack_from("<fff", pos_raw, i * 12))[2]
            for i in range(vert_count)
        ]

        if "indices" in prim:
            idx_raw, idx_stride, idx_acc = read_accessor_raw_bytes(gltf, bin_data, prim["indices"])
            fmt = "<H" if idx_acc["componentType"] == 5123 else "<I"
            indices = [struct.unpack_from(fmt, idx_raw, i * idx_stride)[0] for i in range(idx_acc["count"])]
        else:
            indices = list(range(vert_count))

        kept_tris: List[Tuple[int, int, int]] = []
        used_verts: Dict[int, int] = {}
        old_vert_order: List[int] = []

        for t in range(0, len(indices) - 2, 3):
            a, b, c = indices[t], indices[t + 1], indices[t + 2]
            cz = (world_zs[a] + world_zs[b] + world_zs[c]) / 3.0
            if (cz > 0.0) == keep_positive_z:
                na = used_verts.get(a)
                if na is None:
                    na = len(old_vert_order)
                    used_verts[a] = na
                    old_vert_order.append(a)
                nb = used_verts.get(b)
                if nb is None:
                    nb = len(old_vert_order)
                    used_verts[b] = nb
                    old_vert_order.append(b)
                nc = used_verts.get(c)
                if nc is None:
                    nc = len(old_vert_order)
                    used_verts[c] = nc
                    old_vert_order.append(c)
                kept_tris.append((na, nb, nc))

        if not kept_tris:
            continue

        # Append compact vertex attribute buffers & index buffer
        new_attrs: Dict[str, int] = {}
        for attr_name, attr_acc_idx in prim["attributes"].items():
            raw, elem_size, orig_acc = read_accessor_raw_bytes(gltf, bin_data, attr_acc_idx)
            chunk = bytearray(len(old_vert_order) * elem_size)
            for new_i, old_i in enumerate(old_vert_order):
                chunk[new_i * elem_size : (new_i + 1) * elem_size] = raw[
                    old_i * elem_size : (old_i + 1) * elem_size
                ]
            while len(bin_data) % 4 != 0:
                bin_data.append(0)
            bv_off = len(bin_data)
            bin_data.extend(chunk)
            bv_idx = len(gltf["bufferViews"])
            gltf["bufferViews"].append(
                {
                    "buffer": 0,
                    "byteOffset": bv_off,
                    "byteLength": len(chunk),
                    "target": 34962,
                }
            )
            acc_entry = {
                "bufferView": bv_idx,
                "componentType": orig_acc["componentType"],
                "count": len(old_vert_order),
                "type": orig_acc["type"],
            }
            if attr_name == "POSITION":
                xs = [struct.unpack_from("<fff", chunk, i * 12) for i in range(len(old_vert_order))]
                acc_entry["min"] = [round(min(v[k] for v in xs), 6) for k in range(3)]
                acc_entry["max"] = [round(max(v[k] for v in xs), 6) for k in range(3)]
            new_acc_idx = len(gltf["accessors"])
            gltf["accessors"].append(acc_entry)
            new_attrs[attr_name] = new_acc_idx

        use_u16 = len(old_vert_order) <= 65535
        idx_fmt = "<H" if use_u16 else "<I"
        idx_comp = 5123 if use_u16 else 5125
        flat_indices = [vi for tri in kept_tris for vi in tri]
        idx_bytes = struct.pack(f"<{'H' if use_u16 else 'I'}{len(flat_indices)}" if False else f"<{len(flat_indices)}{'H' if use_u16 else 'I'}", *flat_indices)

        while len(bin_data) % 4 != 0:
            bin_data.append(0)
        idx_off = len(bin_data)
        bin_data.extend(idx_bytes)
        idx_bv_idx = len(gltf["bufferViews"])
        gltf["bufferViews"].append(
            {
                "buffer": 0,
                "byteOffset": idx_off,
                "byteLength": len(idx_bytes),
                "target": 34963,
            }
        )
        new_idx_acc_idx = len(gltf["accessors"])
        gltf["accessors"].append(
            {
                "bufferView": idx_bv_idx,
                "componentType": idx_comp,
                "count": len(flat_indices),
                "type": "SCALAR",
            }
        )

        new_prim = {
            "attributes": new_attrs,
            "indices": new_idx_acc_idx,
            "mode": prim.get("mode", 4),
        }
        if "material" in prim:
            new_prim["material"] = prim["material"]
        new_prims.append(new_prim)

    if not new_prims:
        return None
    new_mesh_idx = len(gltf["meshes"])
    side_tag = "L" if keep_positive_z else "R"
    gltf["meshes"].append(
        {
            "name": f"{src_mesh.get('name', 'mesh')}_{side_tag}",
            "primitives": new_prims,
        }
    )
    return new_mesh_idx


def compact_glb_resources(gltf: dict, bin_data: bytes) -> Tuple[dict, bytes]:
    """Rebuilds nodes/meshes/materials/textures/images/accessors/bufferViews to drop unreferenced data."""
    root_nodes = gltf["scenes"][gltf.get("scene", 0)]["nodes"]

    used_nodes: set[int] = set()
    stack = list(root_nodes)
    while stack:
        ni = stack.pop()
        if ni in used_nodes:
            continue
        used_nodes.add(ni)
        stack.extend(gltf["nodes"][ni].get("children", []))

    used_meshes: set[int] = set()
    for ni in used_nodes:
        n = gltf["nodes"][ni]
        if "mesh" in n:
            used_meshes.add(n["mesh"])

    used_mats: set[int] = set()
    for mi in used_meshes:
        for p in gltf["meshes"][mi]["primitives"]:
            if "material" in p:
                used_mats.add(p["material"])

    # Strip TANGENT from primitives whose material has no normalTexture
    for mi in used_meshes:
        for p in gltf["meshes"][mi]["primitives"]:
            mat_idx = p.get("material")
            has_normal = mat_idx is not None and "normalTexture" in gltf["materials"][mat_idx]
            if not has_normal and "TANGENT" in p["attributes"]:
                del p["attributes"]["TANGENT"]

    used_accs: set[int] = set()
    for mi in used_meshes:
        for p in gltf["meshes"][mi]["primitives"]:
            used_accs.update(p["attributes"].values())
            if "indices" in p:
                used_accs.add(p["indices"])

    used_textures: set[int] = set()
    def collect_tex_refs(obj):
        if isinstance(obj, dict):
            if "index" in obj and isinstance(obj["index"], int):
                used_textures.add(obj["index"])
            for v in obj.values():
                collect_tex_refs(v)
        elif isinstance(obj, list):
            for v in obj:
                collect_tex_refs(v)

    for mat_i in used_mats:
        collect_tex_refs(gltf["materials"][mat_i])

    used_images: set[int] = set()
    used_samplers: set[int] = set()
    for ti in used_textures:
        t = gltf["textures"][ti]
        if "source" in t:
            used_images.add(t["source"])
        if "sampler" in t:
            used_samplers.add(t["sampler"])

    used_bvs: set[int] = set()
    for ii in used_images:
        img = gltf["images"][ii]
        if "bufferView" in img:
            used_bvs.add(img["bufferView"])

    # Remap indices compactly
    node_map = {old: new for new, old in enumerate(sorted(used_nodes))}
    mesh_map = {old: new for new, old in enumerate(sorted(used_meshes))}
    mat_map = {old: new for new, old in enumerate(sorted(used_mats))}
    acc_map = {old: new for new, old in enumerate(sorted(used_accs))}
    tex_map = {old: new for new, old in enumerate(sorted(used_textures))}
    img_map = {old: new for new, old in enumerate(sorted(used_images))}
    samp_map = {old: new for new, old in enumerate(sorted(used_samplers))}

    new_bin = bytearray()
    new_bvs: List[dict] = []
    bv_map: Dict[int, int] = {}

    for old_bv in sorted(used_bvs):
        bv = copy.deepcopy(gltf["bufferViews"][old_bv])
        off = bv.get("byteOffset", 0)
        ln = bv["byteLength"]
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        new_off = len(new_bin)
        new_bin.extend(bin_data[off : off + ln])
        bv["buffer"] = 0
        bv["byteOffset"] = new_off
        bv_map[old_bv] = len(new_bvs)
        new_bvs.append(bv)

    new_accs: List[dict] = []
    for old_ai in sorted(used_accs):
        acc = copy.deepcopy(gltf["accessors"][old_ai])
        old_bv = gltf["bufferViews"][acc["bufferView"]]
        raw, elem_size, _ = read_accessor_raw_bytes(gltf, bin_data, old_ai)
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        new_off = len(new_bin)
        new_bin.extend(raw)
        new_bv_entry: dict = {
            "buffer": 0,
            "byteOffset": new_off,
            "byteLength": len(raw),
        }
        if "target" in old_bv:
            new_bv_entry["target"] = old_bv["target"]
        if new_bv_entry.get("target") == 34962:
            new_bv_entry["byteStride"] = elem_size
        new_bv_idx = len(new_bvs)
        new_bvs.append(new_bv_entry)
        acc["bufferView"] = new_bv_idx
        if "byteOffset" in acc:
            del acc["byteOffset"]
        new_accs.append(acc)

    new_imgs: List[dict] = []
    for old_ii in sorted(used_images):
        img = copy.deepcopy(gltf["images"][old_ii])
        if "bufferView" in img:
            img["bufferView"] = bv_map[img["bufferView"]]
        new_imgs.append(img)

    new_texs: List[dict] = []
    for old_ti in sorted(used_textures):
        tex = copy.deepcopy(gltf["textures"][old_ti])
        if "source" in tex:
            tex["source"] = img_map[tex["source"]]
        if "sampler" in tex:
            tex["sampler"] = samp_map[tex["sampler"]]
        new_texs.append(tex)

    new_samps = [copy.deepcopy(gltf["samplers"][i]) for i in sorted(used_samplers)]

    def remap_tex_refs(obj):
        if isinstance(obj, dict):
            if "index" in obj and isinstance(obj["index"], int):
                obj["index"] = tex_map[obj["index"]]
            for v in obj.values():
                remap_tex_refs(v)
        elif isinstance(obj, list):
            for v in obj:
                remap_tex_refs(v)

    new_mats: List[dict] = []
    for old_mi in sorted(used_mats):
        m = copy.deepcopy(gltf["materials"][old_mi])
        remap_tex_refs(m)
        new_mats.append(m)

    new_meshes: List[dict] = []
    for old_mi in sorted(used_meshes):
        m = copy.deepcopy(gltf["meshes"][old_mi])
        for p in m["primitives"]:
            p["attributes"] = {k: acc_map[v] for k, v in p["attributes"].items()}
            if "indices" in p:
                p["indices"] = acc_map[p["indices"]]
            if "material" in p:
                p["material"] = mat_map[p["material"]]
        new_meshes.append(m)

    new_nodes: List[dict] = []
    for old_ni in sorted(used_nodes):
        n = copy.deepcopy(gltf["nodes"][old_ni])
        if "children" in n:
            n["children"] = [node_map[c] for c in n["children"] if c in node_map]
            if not n["children"]:
                del n["children"]
        if "mesh" in n:
            n["mesh"] = mesh_map[n["mesh"]]
        new_nodes.append(n)

    out_gltf = {
        "asset": gltf.get("asset", {"version": "2.0"}),
        "scene": 0,
        "scenes": [{"name": "Lancia_Fulvia_Scene", "nodes": [node_map[r] for r in root_nodes]}],
        "nodes": new_nodes,
        "meshes": new_meshes,
        "materials": new_mats,
        "textures": new_texs,
        "images": new_imgs,
        "samplers": new_samps,
        "accessors": new_accs,
        "bufferViews": new_bvs,
        "buffers": [{"byteLength": len(new_bin)}],
    }
    if "extensionsUsed" in gltf:
        out_gltf["extensionsUsed"] = gltf["extensionsUsed"]
    if "extensionsRequired" in gltf:
        out_gltf["extensionsRequired"] = gltf["extensionsRequired"]

    return out_gltf, bytes(new_bin)


def main() -> None:
    if not os.path.exists(SRC_GLB_PATH):
        from build_lancia_lowpoly import build_lowpoly_lancia_glb

        build_lowpoly_lancia_glb(OUT_GLB_PATH)
        return

    with open(SRC_GLB_PATH, "rb") as f:
        magic, version, _ = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF" and version == 2
        jlen, jtype = struct.unpack("<II", f.read(8))
        assert jtype == 0x4E4F534A
        gltf = json.loads(f.read(jlen).decode("utf-8"))
        blen, btype = struct.unpack("<II", f.read(8))
        assert btype == 0x004E4942
        bin_data = bytearray(f.read(blen))

    nodes: List[dict] = gltf["nodes"]
    meshes: List[dict] = gltf["meshes"]
    materials: List[dict] = gltf["materials"]

    parent_of: Dict[int, int] = {}
    for i, n in enumerate(nodes):
        for ch in n.get("children", []):
            parent_of[ch] = i

    def get_world_mat(ni: int) -> List[float]:
        chain: List[int] = []
        cur: Optional[int] = ni
        while cur is not None:
            chain.append(cur)
            cur = parent_of.get(cur)
        m = mat_identity()
        for idx in reversed(chain):
            m = mat_mul(m, node_local_mat(nodes[idx]))
        return m

    # 1. Split 00_feux_int & 00_feux_ext into independent Headlight and Taillight materials
    feux_int_idx = next(i for i, m in enumerate(materials) if m.get("name") == "00_feux_int")
    feux_ext_idx = next(i for i, m in enumerate(materials) if m.get("name") == "00_feux_ext")

    head_int_idx = len(materials)
    head_int = copy.deepcopy(materials[feux_int_idx])
    head_int["name"] = "Lamp_Headlight_Fulvia_Int"
    materials.append(head_int)

    head_ext_idx = len(materials)
    head_ext = copy.deepcopy(materials[feux_ext_idx])
    head_ext["name"] = "Lamp_Headlight_Fulvia_Ext"
    materials.append(head_ext)

    tail_int_idx = len(materials)
    tail_int = copy.deepcopy(materials[feux_int_idx])
    tail_int["name"] = "Lamp_Taillight_Fulvia_Int"
    materials.append(tail_int)

    tail_ext_idx = len(materials)
    tail_ext = copy.deepcopy(materials[feux_ext_idx])
    tail_ext["name"] = "Lamp_Taillight_Fulvia_Ext"
    materials.append(tail_ext)

    def reassign_light_subtree(parent_ni: int, from_mat: int, to_mat: int, new_name: str) -> None:
        nodes[parent_ni]["name"] = new_name
        for ch_ni in nodes[parent_ni].get("children", []):
            if "mesh" not in nodes[ch_ni]:
                continue
            m_idx = nodes[ch_ni]["mesh"]
            meshes[m_idx] = copy.deepcopy(meshes[m_idx])
            for p in meshes[m_idx]["primitives"]:
                if p.get("material") == from_mat:
                    p["material"] = to_mat
            nodes[ch_ni]["name"] = f"{new_name}_{ch_ni}"

    for ni in FRONT_LIGHT_INT_NODES:
        reassign_light_subtree(ni, feux_int_idx, head_int_idx, f"HeadlightLamps_Int_{ni}")
    for ni in FRONT_LIGHT_EXT_NODES:
        reassign_light_subtree(ni, feux_ext_idx, head_ext_idx, f"HeadlightLamps_Ext_{ni}")
    for ni in REAR_LIGHT_INT_NODES:
        reassign_light_subtree(ni, feux_int_idx, tail_int_idx, f"TaillightLamps_Int_{ni}")
    for ni in REAR_LIGHT_EXT_NODES:
        reassign_light_subtree(ni, feux_ext_idx, tail_ext_idx, f"TaillightLamps_Ext_{ni}")

    # 2. Rebase transform: translate -> +90 deg Y -> scale
    m_rebase = mat_mul(
        mat_scale(SCALE, SCALE, SCALE),
        mat_mul(mat_rot_y(math.pi * 0.5), mat_translate(-RAW_MID_X, -RAW_MIN_Y, 0.0)),
    )

    # Detach junk ground nodes & wheels/brakes from RootNode (node 2)
    nodes[2]["children"] = [c for c in nodes[2].get("children", []) if c not in DETACH_FROM_ROOT]

    body_xform_idx = len(nodes)
    nodes.append(
        {
            "name": "BodyTransform",
            "matrix": [round(v, 7) for v in m_rebase],
            "children": [0],
        }
    )
    body_shell_idx = len(nodes)
    nodes.append({"name": "BodyShell", "children": [body_xform_idx]})

    # Helper to compute unsteered world bounding box center in raw space
    def compute_raw_center(mesh_node_indices: List[int], unsteer_rad: float = 0.0) -> Tuple[float, float, float]:
        pts: List[Tuple[float, float, float]] = []
        for mni in mesh_node_indices:
            wm = get_world_mat(mni)
            for p in meshes[nodes[mni]["mesh"]]["primitives"]:
                raw, _, acc = read_accessor_raw_bytes(gltf, bin_data, p["attributes"]["POSITION"])
                for i in range(acc["count"]):
                    pts.append(xform_point(wm, struct.unpack_from("<fff", raw, i * 12)))
        mn = [min(p[k] for p in pts) for k in range(3)]
        mx = [max(p[k] for p in pts) for k in range(3)]
        bc = ((mn[0] + mx[0]) * 0.5, (mn[1] + mx[1]) * 0.5, (mn[2] + mx[2]) * 0.5)
        if abs(unsteer_rad) > 1e-6:
            c_r, s_r = math.cos(unsteer_rad), math.sin(unsteer_rad)
            rot_pts = [
                (
                    (p[0] - bc[0]) * c_r + (p[2] - bc[2]) * s_r + bc[0],
                    p[1],
                    -(p[0] - bc[0]) * s_r + (p[2] - bc[2]) * c_r + bc[2],
                )
                for p in pts
            ]
            mn2 = [min(p[k] for p in rot_pts) for k in range(3)]
            mx2 = [max(p[k] for p in rot_pts) for k in range(3)]
            bc = ((mn2[0] + mx2[0]) * 0.5, (mn2[1] + mx2[1]) * 0.5, (mn2[2] + mx2[2]) * 0.5)
        return bc

    def build_aligned_node(raw_mesh_node_idx: int, pivot_raw: Tuple[float, float, float], dest_center: Tuple[float, float, float], unsteer_rad: float, override_mesh_idx: Optional[int] = None, label: str = "Aligned") -> int:
        w_raw = get_world_mat(raw_mesh_node_idx)
        px, py, pz = pivot_raw
        if abs(unsteer_rad) > 1e-6:
            m_unsteer = mat_mul(
                mat_translate(px, py, pz),
                mat_mul(mat_rot_y(unsteer_rad), mat_translate(-px, -py, -pz)),
            )
            w_adj = mat_mul(m_unsteer, w_raw)
        else:
            w_adj = w_raw
        cx, cy, cz = dest_center
        m_final = mat_mul(mat_translate(-cx, -cy, -cz), mat_mul(m_rebase, w_adj))
        idx = len(nodes)
        nodes.append(
            {
                "name": label,
                "matrix": [round(v, 7) for v in m_final],
                "mesh": override_mesh_idx if override_mesh_idx is not None else nodes[raw_mesh_node_idx]["mesh"],
            }
        )
        return idx

    # Compute front wheel centers (average X/Z magnitudes so FL & FR are perfectly symmetric)
    fl_raw_ctr = compute_raw_center([193, 194, 199], FRONT_UNSTEER_RAD)
    fr_raw_ctr = compute_raw_center([196, 197, 201], FRONT_UNSTEER_RAD)
    front_raw_x = (fl_raw_ctr[0] + fr_raw_ctr[0]) * 0.5
    front_raw_y = (fl_raw_ctr[1] + fr_raw_ctr[1]) * 0.5
    front_raw_half_z = (abs(fl_raw_ctr[2]) + abs(fr_raw_ctr[2])) * 0.5

    rear_raw_x = 1.1777
    rear_raw_y = 0.2838
    rear_raw_half_z = 0.6443

    def to_rebased(rx: float, ry: float, rz: float) -> Tuple[float, float, float]:
        return xform_point(m_rebase, (rx, ry, rz))

    susp_nodes: List[int] = []

    # Front Left & Front Right wheels + steering knuckles (including front brake discs!)
    for tag, wheel_mesh_nodes, disc_node, raw_ctr, sym_raw in [
        ("FL", [193, 194, 199], 157, fl_raw_ctr, (front_raw_x, front_raw_y, front_raw_half_z)),
        ("FR", [196, 197, 201], 159, fr_raw_ctr, (front_raw_x, front_raw_y, -front_raw_half_z)),
    ]:
        # Each wheel mesh is centered around its own raw_ctr -> (0,0,0), mounted at symmetric suspension center
        susp_pos = to_rebased(*sym_raw)
        local_ctr = to_rebased(*raw_ctr)
        aligned_wheel_children = [
            build_aligned_node(
                mni,
                raw_ctr,
                local_ctr,
                FRONT_UNSTEER_RAD,
                label=f"Wheel_{tag}_Aligned_{mni}",
            )
            for mni in wheel_mesh_nodes
        ]
        wheel_idx = len(nodes)
        nodes.append({"name": f"Wheel_{tag}", "children": aligned_wheel_children})

        disc_aligned = build_aligned_node(
            disc_node,
            raw_ctr,
            local_ctr,
            FRONT_UNSTEER_RAD,
            label=f"BrakeDisc_{tag}_Aligned",
        )
        knuckle_idx = len(nodes)
        nodes.append({"name": f"SteerKnuckle_{tag}", "children": [wheel_idx, disc_aligned]})

        susp_idx = len(nodes)
        nodes.append(
            {
                "name": f"Suspension_{tag}",
                "translation": [round(susp_pos[0], 5), round(susp_pos[1], 5), round(susp_pos[2], 5)],
                "children": [knuckle_idx],
            }
        )
        susp_nodes.append(susp_idx)

    # Rear Left & Rear Right wheels + split brake rotors
    rear_mesh_nodes = [189, 190, 191, 203]
    for tag, keep_pos_z, sym_raw in [
        ("RL", True, (rear_raw_x, rear_raw_y, rear_raw_half_z)),
        ("RR", False, (rear_raw_x, rear_raw_y, -rear_raw_half_z)),
    ]:
        susp_pos = to_rebased(*sym_raw)
        aligned_wheel_children: List[int] = []
        for mni in rear_mesh_nodes:
            wm = get_world_mat(mni)
            split_m = split_mesh_by_world_z(gltf, bin_data, nodes[mni]["mesh"], wm, keep_pos_z)
            if split_m is not None:
                aligned_wheel_children.append(
                    build_aligned_node(
                        mni,
                        sym_raw,
                        susp_pos,
                        0.0,
                        override_mesh_idx=split_m,
                        label=f"Wheel_{tag}_Aligned_{mni}",
                    )
                )
        wheel_idx = len(nodes)
        nodes.append({"name": f"Wheel_{tag}", "children": aligned_wheel_children})

        # Split rear brake rotor mesh 153 onto Suspension_RL / RR
        susp_children = [wheel_idx]
        wm_disc = get_world_mat(153)
        split_disc = split_mesh_by_world_z(gltf, bin_data, nodes[153]["mesh"], wm_disc, keep_pos_z)
        if split_disc is not None:
            susp_children.append(
                build_aligned_node(
                    153,
                    sym_raw,
                    susp_pos,
                    0.0,
                    override_mesh_idx=split_disc,
                    label=f"BrakeDisc_{tag}_Aligned",
                )
            )

        susp_idx = len(nodes)
        nodes.append(
            {
                "name": f"Suspension_{tag}",
                "translation": [round(susp_pos[0], 5), round(susp_pos[1], 5), round(susp_pos[2], 5)],
                "children": susp_children,
            }
        )
        susp_nodes.append(susp_idx)

    root_idx = len(nodes)
    nodes.append(
        {
            "name": "Lancia_Fulvia_Rallye_Root",
            "children": [body_shell_idx, *susp_nodes],
        }
    )

    gltf["scene"] = 0
    gltf["scenes"] = [{"name": "Lancia_Fulvia_Scene", "nodes": [root_idx]}]

    out_gltf, out_bin = compact_glb_resources(gltf, bytes(bin_data))

    json_bytes = bytearray(json.dumps(out_gltf, separators=(",", ":")).encode("utf-8"))
    while len(json_bytes) % 4 != 0:
        json_bytes.extend(b" ")

    bin_padded = bytearray(out_bin)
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

    print(
        f"Wrote {OUT_GLB_PATH} ({total_len} bytes, {len(out_gltf['nodes'])} nodes, "
        f"{len(out_gltf['materials'])} materials, {len(out_gltf['images'])} images)"
    )


if __name__ == "__main__":
    main()
