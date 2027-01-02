#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/lasley_67.glb` from the CC BY 4.0
"Lasley '67 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/lasley-67-low-poly-model-1269720ec7b84c899eac77c1d325141e
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/lasley_67_-_low_poly_model.glb
Badge atlas sanitized copy: /tmp/opencode/lasley_tex/badges_masked.png (keeps only the badges this car
uses; third-party brand emblems from the original sheet are stripped).

What this script does:
  1. Imports the Sketchfab GLB, bakes world transforms and joins every static body part (body,
     bumpers, hood, spoiler, glass, interior, lights, plates, badges, calipers) into one mesh.
  2. Levels the embedded 0.368 deg roll, drops the model onto z=0, then rotates -90 deg around Z
     so the front (+X) points to Blender -Y (glTF +Z / Babylon +Z) and the left side (+Y) to +X.
  3. Normalizes to metres: 4.00 m long, X/Y centred, wheels resting on z=0.
  4. Creates the hierarchy expected by `extractCarRig`:
       Lasley_Root
         BodyShell -> Lasley_Body
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
         Suspension_RL -> Wheel_RL
         Suspension_RR -> Wheel_RR
  5. Exports a temporary hi-res GLB; optimize externally with gltf-transform
     (webp, quantize, prune) into `public/models/lasley_67.glb`.
"""

from __future__ import annotations

import math
import os
import re
from typing import Iterable

import bpy
from mathutils import Matrix, Vector

SRC_GLB = "/home/wesley/Downloads/lasley_67_-_low_poly_model.glb"
BADGE_ATLAS_MASKED = "/tmp/opencode/lasley_tex/badges_masked.png"
PLATE_ATLAS_MASKED = "/tmp/opencode/lasley_tex/plates_masked.png"
OUT_HIRES = "/tmp/opencode/lasley/lasley_rig_hires.glb"
TARGET_LENGTH = 3.1
SOURCE_ROLL_DEG = 0.0
SOURCE_FLOOR_SHIFT = 0.0

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")

# ---------------------------------------------------------------------------
# 2. Sanitize the badge atlas (strip third-party emblems from the shared sheet)
# ---------------------------------------------------------------------------
SANITIZED_ATLASES = [
    ("Carbadges", BADGE_ATLAS_MASKED),
    ("Numberplates", PLATE_ATLAS_MASKED),
]
BADGE_NORMAL_MASKED = "/tmp/opencode/lasley_tex/badges_normal_masked.png"
for mat_prefix, atlas_path in SANITIZED_ATLASES:
    if not os.path.exists(atlas_path):
        print(f"WARNING: masked atlas {atlas_path} not found, keeping original {mat_prefix} texture")
        continue
    atlas_img = bpy.data.images.load(atlas_path, check_existing=False)
    atlas_img.colorspace_settings.name = "sRGB"
    normal_img = None
    if mat_prefix == "Carbadges" and os.path.exists(BADGE_NORMAL_MASKED):
        normal_img = bpy.data.images.load(BADGE_NORMAL_MASKED, check_existing=False)
        normal_img.colorspace_settings.name = "Non-Color"
    for mat in bpy.data.materials:
        if mat.name.startswith(mat_prefix):
            for n in mat.node_tree.nodes:
                if n.type != "TEX_IMAGE" or not n.image or not n.image.name.startswith("Image_"):
                    continue
                # Lasley's badge material also has a normal map (imprint of the shared emblem sheet):
                # replace it with the masked normal map instead of the base color atlas.
                feeds_normal = any(
                    l.to_node.type == "NORMAL_MAP"
                    for out in n.outputs
                    for l in out.links
                )
                if feeds_normal and normal_img is not None:
                    n.image = normal_img
                else:
                    n.image = atlas_img

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp material per lamp group so the runtime can drive
#     headlights, brake lights, indicators and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_MAT_PREFIXES = [
    ("lasley67_Headlights_UCB", "Lasley_Light_Head"),
    ("lasley67_Bumper_Headlights_UCB", "Lasley_Light_Head"),
    ("lasley67_Brakelights", "Lasley_Light_Brake"),
    ("lasley67_Blinkers", "Lasley_Light_Blinker"),
    ("lasley67_Reverse", "Lasley_Light_Reverse"),
]
for obj in mesh_objects:
    for prefix, newname in LAMP_MAT_PREFIXES:
        if obj.name.startswith(prefix):
            for i, slot in enumerate(obj.material_slots):
                m = slot.material
                if m and m.name == "UCB_Lights_and_Glass":
                    dup = bpy.data.materials.get(newname)
                    if dup is None or dup == m:
                        dup = m.copy()
                        dup.name = newname
                    obj.data.materials[i] = dup
                    print(f"Split lamp material: {obj.name} -> {newname}")
            break

# ---------------------------------------------------------------------------
# 3. Isolate wheels, bake world transforms, join body parts
# ---------------------------------------------------------------------------
wheel_sources: dict[str, bpy.types.Object] = {}
body_parts: list[bpy.types.Object] = []
for obj in mesh_objects:
    m = re.search(r"WheelStock_(FL|FR|RL|RR)", obj.name)
    if m:
        wheel_sources[m.group(1)] = obj
    else:
        body_parts.append(obj)

assert set(wheel_sources.keys()) == {"FL", "FR", "RL", "RR"}, wheel_sources.keys()
print("Wheels:", {k: v.name for k, v in wheel_sources.items()})


def apply_world(obj: bpy.types.Object, *, location: bool) -> None:
    mw = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = mw
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=location, rotation=True, scale=True)


for obj in mesh_objects:
    apply_world(obj, location=True)

bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = body_parts[0]
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Lasley_Body"
body.data.name = "Lasley_Body"

# Wheels: rename to the names `extractCarRig` looks up and put the origin at their centre.
for key, wheel in wheel_sources.items():
    wheel.name = f"Wheel_{key}"
    wheel.data.name = f"Wheel_{key}_Mesh"
    pts = [wheel.matrix_world @ v.co for v in wheel.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center = (mn + mx) * 0.5
    bpy.ops.object.select_all(action="DESELECT")
    wheel.select_set(True)
    bpy.context.view_layer.objects.active = wheel
    bpy.context.scene.cursor.location = center
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    apply_world(wheel, location=False)
    print(
        f"Wheel_{key}: center=({center.x:.3f}, {center.y:.3f}, {center.z:.3f}) "
        f"w={mx.x - mn.x:.3f} dY={mx.y - mn.y:.3f} dZ={mx.z - mn.z:.3f}"
    )

# ---------------------------------------------------------------------------
# 4. Level the source roll, drop to z=0, then rotate -90 deg around Z:
#    front +X -> -Y (glTF +Z), left +Y -> +X.
# ---------------------------------------------------------------------------
root_xform = (
    Matrix.Rotation(math.radians(-90.0), 4, "Z")
    @ Matrix.Translation((0.0, 0.0, -SOURCE_FLOOR_SHIFT))
    @ Matrix.Rotation(math.radians(SOURCE_ROLL_DEG), 4, "X")
)
for obj in [body, *wheel_sources.values()]:
    obj.matrix_world = root_xform @ obj.matrix_world
apply_world(body, location=True)
for key, wheel in wheel_sources.items():
    apply_world(wheel, location=False)

bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 5. Normalize to metres: TARGET_LENGTH long, X/Y centred, lowest point on z=0
# ---------------------------------------------------------------------------
all_pts = [
    o.matrix_world @ v.co
    for o in [body, *wheel_sources.values()]
    for v in o.data.vertices
]
mn_all = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
mx_all = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
SCALE = TARGET_LENGTH / (mx_all.y - mn_all.y)
SHIFT = Vector(((mn_all.x + mx_all.x) * 0.5, (mn_all.y + mx_all.y) * 0.5, mn_all.z))
print(
    f"Normalizing: srcLen={mx_all.y - mn_all.y:.4f} SCALE={SCALE:.6f} "
    f"SHIFT=({SHIFT.x:.3f},{SHIFT.y:.3f},{SHIFT.z:.3f})"
)

for obj in [body, *wheel_sources.values()]:
    obj.data.transform(Matrix.Scale(SCALE, 4))
    obj.location = (obj.location - SHIFT) * SCALE

bpy.context.view_layer.update()

for key, wheel in wheel_sources.items():
    wc = wheel.location
    xs = [v.co.x for v in wheel.data.vertices]
    ys = [v.co.y for v in wheel.data.vertices]
    zs = [v.co.z for v in wheel.data.vertices]
    print(
        f"Final Wheel_{key}: loc=({wc.x:.4f},{wc.y:.4f},{wc.z:.4f}) "
        f"halfW={(max(xs) - min(xs)) * 0.5:.4f} radius={(max(zs) - min(zs)) * 0.5:.4f} "
        f"size=({max(xs) - min(xs):.4f},{max(ys) - min(ys):.4f},{max(zs) - min(zs):.4f})"
    )

body_pts = [body.matrix_world @ v.co for v in body.data.vertices]
print(
    "Body bbox metres: x", round(min(p.x for p in body_pts), 3), round(max(p.x for p in body_pts), 3),
    "y", round(min(p.y for p in body_pts), 3), round(max(p.y for p in body_pts), 3),
    "z", round(min(p.z for p in body_pts), 3), round(max(p.z for p in body_pts), 3),
)
print(f"Body: {len(body.data.polygons)} faces, {len(body.material_slots)} material slots")

# ---------------------------------------------------------------------------
# 6. Build the game rig hierarchy
# ---------------------------------------------------------------------------
def make_empty(name: str, location: Iterable[float] = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    node = bpy.data.objects.new(name, None)
    node.empty_display_size = 0.15
    node.location = Vector(tuple(location))
    bpy.context.collection.objects.link(node)
    return node


def attach(child: bpy.types.Object, parent: bpy.types.Object) -> None:
    bpy.context.view_layer.update()
    world = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    child.matrix_world = world


root = make_empty("Lasley_Root")
body_shell = make_empty("BodyShell")
attach(body_shell, root)
attach(body, body_shell)

for key, wheel in wheel_sources.items():
    wc = wheel.location.copy()
    susp = make_empty(f"Suspension_{key}", wc)
    attach(susp, root)
    if key.startswith("F"):
        knuckle = make_empty(f"SteerKnuckle_{key}", wc)
        attach(knuckle, susp)
        attach(wheel, knuckle)
    else:
        attach(wheel, susp)

for obj in list(bpy.context.scene.objects):
    if obj.type == "EMPTY" and obj.name not in {
        "Lasley_Root",
        "BodyShell",
        "Suspension_FL",
        "Suspension_FR",
        "Suspension_RL",
        "Suspension_RR",
        "SteerKnuckle_FL",
        "SteerKnuckle_FR",
    }:
        bpy.data.objects.remove(obj, do_unlink=True)

bpy.context.view_layer.update()
for obj in bpy.context.scene.objects:
    print(
        f"  NODE {obj.name:<16} parent={obj.parent.name if obj.parent else '-'} "
        f"loc={tuple(round(v, 3) for v in obj.location)} type={obj.type}"
    )

# ---------------------------------------------------------------------------
# 7. Export temporary hi-res GLB
# ---------------------------------------------------------------------------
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
    export_image_format="AUTO",
    export_cameras=False,
    export_lights=False,
    export_animations=False,
    export_extras=False,
)
print("Exported hi-res:", OUT_HIRES, os.path.getsize(OUT_HIRES))
