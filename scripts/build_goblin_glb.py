#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/v12_goblin.glb` from the CC BY 4.0
"Fictional supercar - V12 Goblin" by ollitei.

Source: https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786
Local GLB: /home/wesley/Downloads/fictional_supercar_-_v12_goblin.glb
Baked base colour atlas (green spec-gloss paint baked into diffuse):
  /tmp/opencode/goblin/goblin_basecolor.png

Pipeline:
  - import source, bake world transforms, rotate 180 deg around Z, scale to 4.35 m, drop on z=0
  - remove blob shadow, remove camber from all four wheels (PCA axle alignment)
  - partition car_body faces by UV atlas regions into headlights / brake lights / indicators
  - decimate dense meshes, merge rim+tire per wheel into Wheel_FL/FR/RL/RR (tire darkened via COLOR_0)
  - build rig: Goblin_Root -> BodyShell + Suspension/SteerKnuckle/Wheels
  - export hi-res GLB; optimize externally with gltf-transform (webp + prune).
"""

from __future__ import annotations

import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

SRC_GLB = "/home/wesley/Downloads/fictional_supercar_-_v12_goblin.glb"
BASECOLOR_TEX = "/tmp/opencode/goblin/goblin_basecolor.png"
OUT_HIRES = "/tmp/opencode/goblin/goblin_rig_hires.glb"
TARGET_LENGTH = 4.35


def apply_world(obj: bpy.types.Object, *, location: bool) -> None:
    mw = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = mw
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=location, rotation=True, scale=True)


def make_mat(name: str, color_hex: str, *, metallic=0.0, roughness=0.6, emissive=None, alpha=None, tex=None):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    rgb = tuple(int(color_hex.lstrip("#")[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emissive:
        er = tuple(int(emissive.lstrip("#")[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
        bsdf.inputs["Emission Color"].default_value = (*er, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    if alpha is not None:
        bsdf.inputs["Alpha"].default_value = alpha
        try:
            mat.blend_method = "BLEND"
        except Exception:
            pass
    if tex:
        img = bpy.data.images.load(tex, check_existing=True)
        img.colorspace_settings.name = "sRGB"
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        nt.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def add_solid_color_attribute(obj: bpy.types.Object, rgb: tuple[float, float, float]) -> None:
    me = obj.data
    ca = me.color_attributes.get("Col")
    if ca is not None:
        me.color_attributes.remove(ca)
    ca = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    for d in ca.data:
        d.color = (rgb[0], rgb[1], rgb[2], 1.0)
    me.color_attributes.active_color = ca
    idx = list(me.color_attributes).index(ca)
    me.color_attributes.render_color_index = idx
    me.color_attributes.active_color_index = idx


def assign_single_material(obj: bpy.types.Object, mat: bpy.types.Material) -> None:
    me = obj.data
    me.materials.clear()
    me.materials.append(mat)
    for p in me.polygons:
        p.material_index = 0


def separate_uv_regions(obj: bpy.types.Object, regions: list[tuple[str, list[tuple[float, float, float, float]], bpy.types.Material]]):
    """Move faces whose mean UV (pixel coordinates, origin top-left) lies inside any rect of a group
    into a new object with the given material. Returns list of new objects."""
    me = obj.data
    uv_layer = me.uv_layers.active

    def poly_px(p):
        us = [uv_layer.data[li].uv for li in p.loop_indices]
        mu = sum(u[0] for u in us) / len(us)
        mv = sum(u[1] for u in us) / len(us)
        return mu * 1024.0, (1.0 - mv) * 512.0

    groups: list[list[int]] = [[] for _ in regions]
    for p in me.polygons:
        px, py = poly_px(p)
        for gi, (_name, rects, _mat) in enumerate(regions):
            if any(x0 <= px <= x1 and y0 <= py <= y1 for (x0, x1, y0, y1) in rects):
                groups[gi].append(p.index)
                break

    created: list[bpy.types.Object] = []
    for gi, (name, _rects, mat) in enumerate(regions):
        ids = set(groups[gi])
        if not ids:
            print(f"WARN: lamp region {name} empty")
            continue
        dup = obj.copy()
        dup.data = obj.data.copy()
        bpy.context.collection.objects.link(dup)
        dup.name = name
        dup.data.name = name
        bm = bmesh.new()
        bm.from_mesh(dup.data)
        bm.faces.ensure_lookup_table()
        doomed = [f for f in bm.faces if f.index not in ids]
        bmesh.ops.delete(bm, geom=doomed, context="FACES")
        bm.to_mesh(dup.data)
        bm.free()
        dup.data.update()
        assign_single_material(dup, mat)
        add_solid_color_attribute(dup, (1.0, 1.0, 1.0))
        created.append(dup)
        print(f"Extracted {name}: {len(ids)} faces")

    # delete extracted faces from the source body
    all_ids = {i for g in groups for i in g}
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    doomed = [f for f in bm.faces if f.index in all_ids]
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    bm.to_mesh(me)
    bm.free()
    me.update()
    return created


def decimate(obj: bpy.types.Object, ratio: float) -> None:
    if ratio >= 0.999:
        return
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new("Decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)


def separate_goblin_main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC_GLB)
    bpy.context.view_layer.update()

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    # Drop the blob shadow plane
    for o in list(meshes):
        if "shadow" in o.name.lower():
            bpy.data.objects.remove(o, do_unlink=True)
            meshes.remove(o)
    print(f"Imported {len(meshes)} meshes")

    # Bake world transforms, then rotate 180 around Z (front +Y -> -Y Blender = +Z glTF, left -X -> +X)
    for o in meshes:
        apply_world(o, location=True)

    def bounds(objs):
        pts = [v.co for o in objs for v in o.data.vertices]
        mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        return mn, mx

    for o in meshes:
        o.data.transform(Matrix.Rotation(math.pi, 4, "Z"))

    mn, mx = bounds(meshes)
    SCALE = TARGET_LENGTH / (mx.y - mn.y)
    cx = (mn.x + mx.x) * 0.5
    cy = (mn.y + mx.y) * 0.5
    print(f"Normalizing: srcLen={mx.y - mn.y:.5f} SCALE={SCALE:.5f} floor={mn.z:.5f}")
    xform = Matrix.Scale(SCALE, 4) @ Matrix.Translation((-cx, -cy, -mn.z))
    for o in meshes:
        o.data.transform(xform)
        o.data.update()

    # locate wheel groups
    by_name = {o.name: o for o in meshes}
    print("Mesh names:", sorted(by_name.keys()))
    corners = {"FL": ("car_wheel_FL_car_body_0", "car_wheel_FL_car_tire_0", "car_brake_FL_car_body_0"),
               "FR": ("car_wheel_FR_car_body_0", "car_wheel_FR_car_tire_0", "car_brake_FR_car_body_0"),
               "RL": ("car_wheel_BL_car_body_0", "car_wheel_BL_car_tire_0", "car_brake_BL_car_body_0"),
               "RR": ("car_wheel_BR_car_body_0", "car_wheel_BR_car_tire_0", "car_brake_BR_car_body_0")}

    # Level camber per corner using PCA on tire+rim vertices
    for key, (rim_name, tire_name, brake_name) in corners.items():
        rim = by_name[rim_name]
        tire = by_name[tire_name]
        brake = by_name[brake_name]
        tpts = np.array([v.co[:] for v in tire.data.vertices])
        center = Vector(((tpts[:, 0].min() + tpts[:, 0].max()) * 0.5,
                         (tpts[:, 1].min() + tpts[:, 1].max()) * 0.5,
                         (tpts[:, 2].min() + tpts[:, 2].max()) * 0.5))
        wpts = np.array([v.co[:] for o in (rim, tire) for v in o.data.vertices]) - np.array(center)
        cov = np.cov(wpts.T)
        vals, vecs = np.linalg.eigh(cov)
        axis = vecs[:, np.argmin(vals)]
        if axis[0] < 0:
            axis = -axis
        theta = math.atan2(axis[2], axis[0])
        # rotate around Blender Y (front axis) through wheel center to cancel the embedded camber
        # (R_y(theta) maps the axle vector (x, 0, z) to (x', 0, 0), since tan(theta) = z / x)
        R = Matrix.Rotation(theta, 4, "Y")
        for o in (rim, tire, brake):
            T = Matrix.Translation(center) @ R @ Matrix.Translation(-center)
            o.data.transform(T)
            o.data.update()
        print(f"Wheel {key}: center=({center.x:.3f},{center.y:.3f},{center.z:.3f}) camber_fix={math.degrees(theta):.3f} deg")

    # drop everything so wheels touch z=0 again
    mn_all, _mx_all = bounds(meshes)
    for o in meshes:
        o.data.transform(Matrix.Translation((0, 0, -mn_all.z)))
        o.data.update()

    # ABA: materials
    mat_body = make_mat("Goblin_Body", "#ffffff", metallic=0.25, roughness=0.34, tex=BASECOLOR_TEX)
    mat_clear = make_mat("Goblin_Clearcoat", "#0b0d10", metallic=0.3, roughness=0.08)
    mat_glass = make_mat("Goblin_Glass", "#122028", metallic=0.0, roughness=0.05, alpha=0.36)
    mat_head = make_mat("Goblin_Light_Head", "#e8f3ff", metallic=0.1, roughness=0.1, emissive="#dcecff")
    mat_brake = make_mat("Goblin_Light_Brake", "#4a0503", metallic=0.1, roughness=0.15, emissive="#b80a00")
    mat_blink = make_mat("Goblin_Light_Blinker", "#7a3d04", metallic=0.1, roughness=0.2, emissive="#ff9500")

    body = by_name["car_body_car_body_0"]
    clearcoat = by_name["clearcoat_clearcoat_0"]
    glass = by_name["car_glass_car_glass_0"]

    # Partition UV lamp regions from the body atlas
    lamps = separate_uv_regions(
        body,
        [
            ("Goblin_Headlights", [(196, 264, 373, 403)], mat_head),
            ("Goblin_Brakelights", [(619, 837, 309, 331)], mat_brake),
            ("Goblin_Indicators", [(749, 795, 336, 366), (621, 696, 333, 342)], mat_blink),
        ],
    )
    assign_single_material(body, mat_body)
    add_solid_color_attribute(body, (1.0, 1.0, 1.0))
    body.name = "Goblin_Body"
    body.data.name = "Goblin_Body"

    assign_single_material(clearcoat, mat_clear)
    clearcoat.name = "Goblin_Clearcoat"
    clearcoat.data.name = "Goblin_Clearcoat"
    assign_single_material(glass, mat_glass)
    glass.name = "Goblin_Glass"
    glass.data.name = "Goblin_Glass"

    # decimate dense meshes
    decimate(body, 0.56)
    decimate(clearcoat, 0.32)
    for key, (rim_name, tire_name, brake_name) in corners.items():
        decimate(by_name[rim_name], 0.40)
        decimate(by_name[tire_name], 0.66)
        decimate(by_name[brake_name], 0.55)
    decimate(glass, 0.85)
    for l in lamps:
        decimate(l, 0.92)
    decimate(body, 1.0)

    # wheels: join rim+tire into one mesh, tire faces darkened through vertex colour
    wheel_objs = {}
    for key, (rim_name, tire_name, brake_name) in corners.items():
        rim = by_name[rim_name]
        tire = by_name[tire_name]
        brake = by_name[brake_name]
        assign_single_material(rim, mat_body)
        assign_single_material(tire, mat_body)
        add_solid_color_attribute(rim, (1.0, 1.0, 1.0))
        add_solid_color_attribute(tire, (0.035, 0.035, 0.038))
        assign_single_material(brake, mat_body)
        brake.name = f"Brake_{key}"
        brake.data.name = f"Brake_{key}"
        # join tire into rim
        bpy.ops.object.select_all(action="DESELECT")
        rim.select_set(True)
        tire.select_set(True)
        bpy.context.view_layer.objects.active = rim
        bpy.ops.object.join()
        wheel = bpy.context.view_layer.objects.active
        wheel.name = f"Wheel_{key}"
        wheel.data.name = f"Wheel_{key}_Mesh"
        # origin at wheel centre
        pts = [v.co for v in wheel.data.vertices]
        center = Vector(((min(p.x for p in pts) + max(p.x for p in pts)) * 0.5,
                         (min(p.y for p in pts) + max(p.y for p in pts)) * 0.5,
                         (min(p.z for p in pts) + max(p.z for p in pts)) * 0.5))
        wheel.data.transform(Matrix.Translation(-center))
        wheel.location = center
        wheel.data.update()
        wheel_objs[key] = wheel
        xs = [v.co.x for v in wheel.data.vertices]
        ys = [v.co.y for v in wheel.data.vertices]
        zs = [v.co.z for v in wheel.data.vertices]
        print(f"Final Wheel_{key}: loc=({center.x:.3f},{center.y:.3f},{center.z:.3f}) halfW={(max(xs)-min(xs))*0.5:.3f} radius={(max(zs)-min(zs))*0.5:.3f} size=({max(xs)-min(xs):.3f},{max(ys)-min(ys):.3f},{max(zs)-min(zs):.3f})")

    # Build rig hierarchy
    def make_empty(name, loc=(0.0, 0.0, 0.0)):
        e = bpy.data.objects.new(name, None)
        e.empty_display_size = 0.15
        e.location = Vector(loc)
        bpy.context.collection.objects.link(e)
        return e

    def attach(child, parent):
        bpy.context.view_layer.update()
        world = child.matrix_world.copy()
        child.parent = parent
        child.matrix_parent_inverse = parent.matrix_world.inverted()
        child.matrix_world = world

    root = make_empty("Goblin_Root")
    body_shell = make_empty("BodyShell")
    attach(body_shell, root)
    for o in [body, clearcoat, glass, *lamps]:
        attach(o, body_shell)

    for key, wheel in wheel_objs.items():
        wc = wheel.location.copy()
        susp = make_empty(f"Suspension_{key}", wc)
        attach(susp, root)
        brake = by_name[corners[key][2]]
        if key.startswith("F"):
            knuckle = make_empty(f"SteerKnuckle_{key}", wc)
            attach(knuckle, susp)
            attach(wheel, knuckle)
            attach(brake, knuckle)
        else:
            attach(wheel, susp)
            attach(brake, susp)

    keep_empties = {"Goblin_Root", "BodyShell", "Suspension_FL", "Suspension_FR", "Suspension_RL", "Suspension_RR", "SteerKnuckle_FL", "SteerKnuckle_FR"}
    for o in list(bpy.context.scene.objects):
        if o.type == "EMPTY" and o.name not in keep_empties:
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.context.view_layer.update()
    total_polys = sum(len(o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    print(f"Total polys after decimation: {total_polys}")
    for o in bpy.context.scene.objects:
        print(f"  NODE {o.name:<20} parent={o.parent.name if o.parent else '-'} sy={o.type} polys={len(o.data.polygons) if o.type=='MESH' else '-'}")

    os.makedirs(os.path.dirname(OUT_HIRES), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_HIRES,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=False,
        export_vertex_color="ACTIVE",
    )
    print("Exported hi-res:", OUT_HIRES, os.path.getsize(OUT_HIRES))


if __name__ == "__main__":
    separate_goblin_main()
