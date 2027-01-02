"""Headless pure-Python glTF 2.0 (.glb) compiler for scripts/build_muscle_1970.py.

When Blender CLI is unavailable in the runtime environment, this module reuses
the bmesh/mathutils/bpy runtime from export_hatch_turbo_glb_headless.py, adds
create_icosphere support, executes scripts/build_muscle_1970.py, and exports
public/models/challenger_rt.glb and godot_project/assets/challenger_rt.glb.
"""

from __future__ import annotations

import math
import os
import pathlib
import shutil
import sys
import types

import export_hatch_turbo_glb_headless as base


def bm_create_icosphere(bm: base.BMesh, subdivisions: int = 1, radius: float = 1.0):
    t = (1.0 + math.sqrt(5.0)) * 0.5
    raw_verts = [
        (-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0),
        (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
        (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1),
    ]
    pts = []
    for x, y, z in raw_verts:
        ln = math.sqrt(x * x + y * y + z * z)
        pts.append(base.Vector((x / ln * radius, y / ln * radius, z / ln * radius)))

    tris = [
        (0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11),
        (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
        (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9),
        (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1),
    ]

    for _ in range(max(0, int(subdivisions) - 1)):
        mid_cache: dict[tuple[int, int], int] = {}

        def midpoint(i0: int, i1: int) -> int:
            key = (i0, i1) if i0 < i1 else (i1, i0)
            if key in mid_cache:
                return mid_cache[key]
            m = (pts[i0] + pts[i1]) * 0.5
            ln = m.length
            idx = len(pts)
            pts.append(m * (radius / ln if ln > 1e-12 else 1.0))
            mid_cache[key] = idx
            return idx

        new_tris = []
        for a, b, c in tris:
            ab = midpoint(a, b)
            bc = midpoint(b, c)
            ca = midpoint(c, a)
            new_tris.extend(((a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)))
        tris = new_tris

    vs = [bm.verts.new(p) for p in pts]
    for a, b, c in tris:
        bm.faces.new([vs[a], vs[b], vs[c]])
    return {"verts": vs}


def run_build_and_export(dry_run_path: str | None = None):
    created_materials: list[base.MaterialData] = []
    created_objects: list[base.SceneObject] = []

    def new_material(name: str) -> base.MaterialData:
        m = base.MaterialData(name)
        created_materials.append(m)
        return m

    def new_object(name: str, data=None) -> base.SceneObject:
        return base.SceneObject(name, data)

    def link_obj(obj: base.SceneObject):
        if obj not in created_objects:
            created_objects.append(obj)

    def clear_data(*_args, **_kwargs):
        created_materials.clear()
        created_objects.clear()

    def export_gltf(filepath: str, **_kwargs):
        base.export_glb_scene(created_objects, created_materials, filepath)

    mathutils_mod = types.ModuleType("mathutils")
    mathutils_mod.Vector = base.Vector
    mathutils_mod.Matrix = base.Matrix
    mathutils_mod.Euler = base.Euler
    mathutils_mod.Quaternion = base.Quaternion

    bmesh_mod = types.ModuleType("bmesh")
    bmesh_mod.new = base.BMesh
    bmesh_mod.ops = types.SimpleNamespace(
        create_cube=base.bm_create_cube,
        create_cone=base.bm_create_cone,
        create_icosphere=bm_create_icosphere,
        scale=base.bm_scale,
        translate=base.bm_translate,
        rotate=base.bm_rotate,
        remove_doubles=base.bm_remove_doubles,
        recalc_face_normals=base.bm_recalc_face_normals,
    )

    bpy_mod = types.ModuleType("bpy")
    bpy_mod.data = types.SimpleNamespace(
        materials=types.SimpleNamespace(new=new_material),
        meshes=types.SimpleNamespace(new=lambda name: base.MeshData(name)),
        objects=types.SimpleNamespace(new=new_object),
        worlds=types.SimpleNamespace(new=lambda n: None),
        cameras=types.SimpleNamespace(new=lambda n: None),
        lights=types.SimpleNamespace(new=lambda n, type=None: None),
        collections=types.SimpleNamespace(new=lambda n: None),
    )
    bpy_mod.context = types.SimpleNamespace(
        collection=types.SimpleNamespace(objects=types.SimpleNamespace(link=link_obj)),
    )
    bpy_mod.ops = types.SimpleNamespace(
        wm=types.SimpleNamespace(
            read_factory_settings=clear_data,
            save_as_mainfile=lambda filepath: None,
        ),
        export_scene=types.SimpleNamespace(gltf=export_gltf),
        object=types.SimpleNamespace(select_all=lambda action="SELECT": None, delete=clear_data),
    )

    sys.modules["bpy"] = bpy_mod
    sys.modules["bmesh"] = bmesh_mod
    sys.modules["mathutils"] = mathutils_mod

    script_path = pathlib.Path(__file__).resolve().parent / "build_muscle_1970.py"
    ns = {"__file__": str(script_path), "__name__": "headless_build"}
    exec(script_path.read_text(encoding="utf-8"), ns)

    clear_data()
    mats = ns["create_materials"]()
    car_root = ns["create_empty"]("Challenger_RT_Root", (0, 0, 0))
    body_group, _ = ns["build_body_and_panels"](mats, car_root)
    int_group = ns["build_interior"](mats, car_root)
    mech_group = ns["build_chassis_engine_drivetrain"](mats, car_root)
    ns["build_suspension_and_wheels"](mats, car_root)

    for grp in (body_group, int_group, mech_group):
        grp.location.z = -0.046

    total_verts = sum(len(o.data.vertices) for o in created_objects if o.type == "MESH")
    total_faces = sum(len(o.data.polygons) for o in created_objects if o.type == "MESH")

    if dry_run_path:
        export_gltf(os.path.abspath(dry_run_path))
        print(f"DRY_RUN_EXPORT_OK verts={total_verts} faces={total_faces} bytes={os.path.getsize(dry_run_path)}")
        return

    glb_path = os.path.abspath("public/models/challenger_rt.glb")
    godot_glb_path = os.path.abspath("godot_project/assets/challenger_rt.glb")
    export_gltf(glb_path)
    os.makedirs(os.path.dirname(godot_glb_path), exist_ok=True)
    shutil.copyfile(glb_path, godot_glb_path)
    print(f"HEADLESS_EXPORT_OK verts={total_verts} faces={total_faces} bytes={os.path.getsize(glb_path)}")


if __name__ == "__main__":
    dry = sys.argv[1] if len(sys.argv) > 1 else None
    run_build_and_export(dry)
