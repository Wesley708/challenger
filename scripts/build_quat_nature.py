#!/usr/bin/env python3
"""
Builds web-ready vegetation/rock GLBs from Quaternius' "Ultimate Nature Pack" (CC0 1.0).

Source pack: https://quaternius.com/packs/ultimatenature.html (archive:
https://opengameart.org/content/low-poly-nature-pack-1, CC0).
Input FBX folder: /tmp/opencode/quat_un/Ultimate Nature Pack - Jun 2019/FBX
Output: public/assets/models/quat_*.glb

Each FBX is a single low-poly mesh with flat solid-colour materials (Wood, Green,
DarkGreen, Snow, Rock...). We bake those material colours into a COLOR_0 vertex-colour
attribute (linear values from the calibrated natural palette in SRGB_PALETTE), collapse
everything to one white PBR material (so thin instances can tint
the canopy via the instance colour buffer, like pine_tree.glb / leafy_tree.glb), split
trees into `<Name>_Trunk` / `<Name>_Canopy` nodes, centre XY at the base and rescale to
a target height in metres.

Usage: blender --background --factory-startup --python scripts/build_quat_nature.py
"""

from __future__ import annotations

import os

import bmesh
import bpy
from mathutils import Matrix, Vector

SRC_DIR = "/tmp/opencode/quat_un/Ultimate Nature Pack - Jun 2019/FBX"
OUT_DIR = "/home/wesley/Documentos/challenger/public/assets/models"

TRUNK_MATS = {"Wood", "White", "Black", "LightWood"}

# name: (source FBX basename, target height in metres, split into Trunk + Canopy)
MODELS: dict[str, tuple[str, float, bool]] = {
    # Coast trees (existing pine_tree.glb ~17 m is instanced at ~0.47 scale -> ~8 m tall)
    "quat_pine_1": ("PineTree_1", 16.0, True),
    "quat_pine_2": ("PineTree_3", 16.0, True),
    "quat_common_1": ("CommonTree_1", 12.5, True),
    "quat_common_2": ("CommonTree_4", 12.5, True),
    "quat_birch_1": ("BirchTree_1", 12.5, True),
    "quat_willow_1": ("Willow_1", 11.0, True),
    "quat_common_autumn_1": ("CommonTree_Autumn_1", 12.5, True),
    "quat_birch_autumn_1": ("BirchTree_Autumn_1", 12.5, True),
    # Alpine snow trees (procedural alpine snow pine is 8.25 m, instanced at 0.7-1.4)
    "quat_pine_snow_1": ("PineTree_Snow_1", 8.25, True),
    "quat_pine_snow_2": ("PineTree_Snow_4", 8.25, True),
    "quat_birch_snow_1": ("BirchTree_Snow_1", 9.0, True),
    "quat_common_snow_1": ("CommonTree_Snow_1", 9.0, True),
    # Bushes / plants / cacti (single mesh, existing bush_shrub.glb is ~1.2 m)
    "quat_bush_1": ("Bush_1", 1.45, False),
    "quat_bush_2": ("Bush_2", 1.35, False),
    "quat_bush_berries_1": ("BushBerries_1", 1.5, False),
    "quat_bush_snow_1": ("Bush_Snow_1", 1.35, False),
    "quat_plant_1": ("Plant_1", 0.7, False),
    "quat_plant_2": ("Plant_2", 0.8, False),
    "quat_cactus_1": ("Cactus_1", 2.6, False),
    "quat_cactus_2": ("Cactus_2", 2.4, False),
    "quat_cactus_3": ("Cactus_3", 3.2, False),
    "quat_cactus_flower_1": ("CactusFlower_1", 2.6, False),
    # Rocks / logs (existing rock_boulder.glb is ~1.5 m)
    "quat_rock_1": ("Rock_1", 1.3, False),
    "quat_rock_2": ("Rock_3", 1.2, False),
    "quat_rock_3": ("Rock_5", 1.4, False),
    "quat_rock_moss_1": ("Rock_Moss_1", 1.3, False),
    "quat_rock_moss_2": ("Rock_Moss_3", 1.3, False),
    "quat_rock_snow_1": ("Rock_Snow_1", 1.3, False),
    "quat_rock_snow_2": ("Rock_Snow_4", 1.3, False),
    "quat_stump": ("TreeStump", 0.85, False),
    "quat_log_moss": ("WoodLog_Moss", 0.75, False),
}


# Recalibrated natural palette: midpoint between the pack's authored FBX Kd values
# (too dark/desaturated in-game, especially at night) and the earlier over-saturated
# "vivid" palette (neon lime). Tuned against the game lighting so sunlit canopies land
# near the reference greens (#4f8f38 / #356b2d), autumn (#d97a2e), snow (#eef4fb),
# wood (#7a563c), rock (#8e949c) and birch bark (#e3e1d8). Vertex colours are written
# in LINEAR space (glTF).
SRGB_PALETTE = {
    "Green": "#4f8f38",
    "DarkGreen": "#356b2d",
    "Orange": "#d97a2e",
    "Leaves": "#a67c52",
    "Wood": "#7a563c",
    "LightWood": "#a67c55",
    "White": "#e3e1d8",
    "Black": "#3c3c3c",
    "Berry": "#bf3644",
    "Rock": "#8e949c",
    "Snow": "#eef4fb",
    "Cyan": "#1fa7aa",
    "LightOrange": "#e2a040",
    "Yellow": "#d4ae45",
    "Pink": "#d16aa0",
    "Mushroom_Bottom": "#c2aa98",
    "Mushroom_Top": "#826a5e",
    "Coconuts": "#7a5546",
}


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(hex_color: str) -> tuple[float, float, float]:
    h = hex_color.lstrip("#")
    return tuple(srgb_to_linear(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))  # type: ignore[return-value]


def material_rgb(mat: bpy.types.Material) -> tuple[float, float, float]:
    """Linear RGB of the material's base colour, using the vivid palette for known names."""
    base = mat.name.split(".")[0]
    if base in SRGB_PALETTE:
        return hex_to_linear(SRGB_PALETTE[base])
    if mat.use_nodes and mat.node_tree:
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                inp = node.inputs.get("Base Color")
                if inp is not None:
                    c = inp.default_value
                    return (float(c[0]), float(c[1]), float(c[2]))
    c = mat.diffuse_color
    return (float(c[0]), float(c[1]), float(c[2]))


def get_quat_material() -> bpy.types.Material:
    mat = bpy.data.materials.get("QuatNature")
    if mat is None:
        mat = bpy.data.materials.new("QuatNature")
        mat.use_nodes = True
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.9
        bsdf.inputs["Metallic"].default_value = 0.0
    return mat


def bake_vertex_colors_and_single_mat(obj: bpy.types.Object) -> None:
    me = obj.data
    mat_rgb: dict[str, tuple[float, float, float]] = {}
    for slot in obj.material_slots:
        if slot.material and slot.material.name not in mat_rgb:
            mat_rgb[slot.material.name] = material_rgb(slot.material)
    slot_names = [s.material.name if s.material else "" for s in obj.material_slots]

    ca = me.color_attributes.get("Col")
    if ca is not None:
        me.color_attributes.remove(ca)
    ca = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    for poly in me.polygons:
        name = slot_names[poly.material_index] if poly.material_index < len(slot_names) else ""
        rgb = mat_rgb.get(name, (0.5, 0.5, 0.5))
        for li in poly.loop_indices:
            ca.data[li].color = (rgb[0], rgb[1], rgb[2], 1.0)
    me.color_attributes.active_color = ca
    me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
    me.color_attributes.active_color_index = list(me.color_attributes).index(ca)

    mat = get_quat_material()
    me.materials.clear()
    me.materials.append(mat)
    for p in me.polygons:
        p.material_index = 0


def split_by_trunk(obj: bpy.types.Object, base: str) -> list[bpy.types.Object]:
    """Split the single mesh into Trunk (Wood/White/Black) and Canopy (leaves/snow)."""
    me = obj.data
    slot_names = [s.material.name if s.material else "" for s in obj.material_slots]
    trunk_idx = {i for i, n in enumerate(slot_names) if n.split(".")[0] in TRUNK_MATS}

    def make_part(keep_trunk: bool, suffix: str) -> bpy.types.Object | None:
        dup = obj.copy()
        dup.data = obj.data.copy()
        bpy.context.collection.objects.link(dup)
        bm = bmesh.new()
        bm.from_mesh(dup.data)
        bm.faces.ensure_lookup_table()
        doomed = []
        for f in bm.faces:
            is_trunk = f.material_index in trunk_idx
            if is_trunk != keep_trunk:
                doomed.append(f)
        if len(doomed) == len(bm.faces):
            bm.free()
            bpy.data.objects.remove(dup, do_unlink=True)
            return None
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
        bm.to_mesh(dup.data)
        bm.free()
        dup.data.update()
        dup.name = f"{base}_{suffix}"
        dup.data.name = f"{base}_{suffix}"
        return dup

    trunk = make_part(True, "Trunk")
    canopy = make_part(False, "Canopy")
    for o in (trunk, canopy):
        if o is not None:
            bake_vertex_colors_and_single_mat(o)
    bpy.data.objects.remove(obj, do_unlink=True)
    return [o for o in (trunk, canopy) if o is not None]


def normalize(obj: bpy.types.Object, target_height: float) -> None:
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    height = max(1e-5, mx.z - mn.z)
    scale = target_height / height
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    xform = Matrix.Scale(scale, 4) @ Matrix.Translation((-cx, -cy, -mn.z))
    obj.data.transform(xform)
    obj.matrix_world = Matrix.Identity(4)
    obj.data.update()


def build_one(name: str, src: str, target_height: float, split: bool) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=os.path.join(SRC_DIR, f"{src}.fbx"))
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if len(meshes) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active or meshes[0]
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    normalize(obj, target_height)
    if split:
        parts = split_by_trunk(obj, name.capitalize().replace("_", ""))
    else:
        bake_vertex_colors_and_single_mat(obj)
        obj.name = name.capitalize().replace("_", "")
        obj.data.name = obj.name
        parts = [obj]

    out = os.path.join(OUT_DIR, f"{name}.glb")
    kwargs = dict(
        filepath=out,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=False,
    )
    try:
        bpy.ops.export_scene.gltf(export_vertex_color="ACTIVE", **kwargs)
    except TypeError:
        bpy.ops.export_scene.gltf(**kwargs)

    parts_desc = []
    for o in parts:
        zs = [v.co.z for v in o.data.vertices]
        ys = [v.co.y for v in o.data.vertices]
        parts_desc.append(
            f"{o.name}: {len(o.data.polygons)} tris h={max(zs) - min(zs):.2f} (z {min(zs):.2f}..{max(zs):.2f}, y {min(ys):.2f}..{max(ys):.2f})"
        )
    print(f"BUILT {name}.glb <- {src}.fbx ({os.path.getsize(out)} B) | " + " ; ".join(parts_desc))


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    for name, (src, height, split) in MODELS.items():
        try:
            build_one(name, src, height, split)
        except Exception as exc:  # noqa: BLE001
            print(f"ERROR {name} ({src}): {exc}")
            import traceback

            traceback.print_exc()


if __name__ == "__main__":
    main()
