#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/exterminator_00.glb` from the CC BY 4.0
"Exterminator '00 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/exterminator-00-low-poly-model-857f048c4bbb40b4be4fb0b765a52116
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/exterminator_00_-_low_poly_model.glb
Masked atlases: /tmp/opencode/batch_tex/exterminator/{badges,plates,bottom}_masked.png
(keeps only the UV-covered parts of each atlas; third-party emblems/parody marks and
unused plate designs from the original sheets are stripped).

What this script does:
  1. Imports the Sketchfab GLB, splits the shared lamp material into four emissive-ready
     material slots (Head, Brake, Blinker, Reverse), replaces the badge/plate/bottom atlases
     with their masked versions, bakes world transforms, and joins every static body part
     (body, bumpers, hood, spoiler, glass, interior, lights, plates, badges, suspension,
     exhaust, calipers) into one mesh.
  2. Keeps the four `WheelsStock_FL/FR/RL/RR` meshes isolated (source names use "Wheels"!),
     renames them to `Wheel_FL/FR/RL/RR`, and moves each origin to its bbox centre.
  3. Rotates -90 deg around Z so the front (+X) points to Blender -Y (glTF +Z / Babylon +Z)
     and the left side (+Y) to +X, then normalizes to 4.40 m, X/Y centred and z_min = 0
     (this also applies the native bbox centre offset of +0.0228 m along front/back).
  4. Creates the hierarchy expected by `extractCarRig`:
       Exterminator_Root
         BodyShell -> Exterminator_Body
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
         Suspension_RL -> Wheel_RL
         Suspension_RR -> Wheel_RR
  5. Exports a temporary hi-res GLB; optimize externally with gltf-transform
     (webp, quantize, prune) into `public/models/exterminator_00.glb`.
"""

from __future__ import annotations

import math
import os
import re
from typing import Iterable

import bpy
from mathutils import Matrix, Vector

SRC_GLB = "/home/wesley/Downloads/exterminator_00_-_low_poly_model.glb"
BADGE_ATLAS_MASKED = "/tmp/opencode/batch_tex/exterminator/badges_masked.png"
PLATE_ATLAS_MASKED = "/tmp/opencode/batch_tex/exterminator/plates_masked.png"
BOTTOM_ATLAS_MASKED = "/tmp/opencode/batch_tex/exterminator/bottom_masked.png"
OUT_HIRES = "/tmp/opencode/build_exterminator/exterminator_rig_hires.glb"
TARGET_LENGTH = 4.40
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
# 2. Sanitize badge/plate/bottom atlases (strip unused atlas areas)
# ---------------------------------------------------------------------------
ATLAS_SWAPS = [
    ("Carbadges_misc_U", "Image_8", BADGE_ATLAS_MASKED, "badges_masked.png"),
    ("Numberplates_Misk_U", "Image_9", PLATE_ATLAS_MASKED, "plates_masked.png"),
    ("UCB_BOTTOM_LT", "Image_3", BOTTOM_ATLAS_MASKED, "bottom_masked.png"),
]
for mat_name, source_image_name, atlas_path, label in ATLAS_SWAPS:
    if not os.path.exists(atlas_path):
        print(f"WARNING: masked atlas {atlas_path} not found, keeping original {mat_name} texture")
        continue
    atlas_img = bpy.data.images.load(atlas_path, check_existing=False)
    atlas_img.colorspace_settings.name = "sRGB"
    replaced = 0
    for mat in bpy.data.materials:
        if mat.name != mat_name:
            continue
        for n in mat.node_tree.nodes:
            if (
                n.type == "TEX_IMAGE"
                and n.image
                and n.image.name == source_image_name
            ):
                n.image = atlas_img
                replaced += 1
    print(f"Atlas swap: {mat_name} / {source_image_name} -> {label} ({replaced} node(s))")
    if replaced == 0:
        raise RuntimeError(f"Could not find texture node {source_image_name} on {mat_name}")

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp material per lamp group so the runtime can drive
#     headlights, brake lights, indicators and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_MAT_PREFIXES = [
    ("Exterminator00_Headlights_UCB_Lights_and_Glass", "Exterminator_Light_Head"),
    ("Exterminator00_Brakelights_UCB_Lights_and_Glass", "Exterminator_Light_Brake"),
    ("Exterminator00_Blinkers_UCB_Lights_and_Glass", "Exterminator_Light_Blinker"),
    ("Exterminator00_Reverse_UCB_Lights_and_Glass", "Exterminator_Light_Reverse"),
]
lamp_dups: dict[str, bpy.types.Material] = {}
for obj in mesh_objects:
    for prefix, newname in LAMP_MAT_PREFIXES:
        if obj.name.startswith(prefix):
            for i, slot in enumerate(obj.material_slots):
                m = slot.material
                if m and m.name == "UCB_Lights_and_Glass":
                    dup = lamp_dups.get(newname)
                    if dup is None:
                        dup = m.copy()
                        dup.name = newname
                        lamp_dups[newname] = dup
                    obj.data.materials[i] = dup
                    print(f"Split lamp material: {obj.name} -> {newname}")
            break

missing_lamps = {name for _, name in LAMP_MAT_PREFIXES} - set(lamp_dups.keys())
if missing_lamps:
    raise RuntimeError(f"Missing lamp material splits: {sorted(missing_lamps)}")

# ---------------------------------------------------------------------------
# 3. Isolate wheels, bake world transforms, join body parts
# ---------------------------------------------------------------------------
wheel_sources: dict[str, bpy.types.Object] = {}
body_parts: list[bpy.types.Object] = []
for obj in mesh_objects:
    # Source wheel nodes are named `WheelsStock_*` (with an "s"); calipers are `CaliperStock_*`.
    m = re.search(r"(?:Wheels?Stock|Wheel)_(FL|FR|RL|RR)(?:_|$)", obj.name)
    if m:
        wheel_sources[m.group(1)] = obj
    else:
        body_parts.append(obj)

assert set(wheel_sources.keys()) == {"FL", "FR", "RL", "RR"}, wheel_sources.keys()
print("Wheels:", {k: v.name for k, v in wheel_sources.items()})

calipers = [o for o in body_parts if "CaliperStock_" in o.name]
print("Calipers joined into body (do not spin with wheels):", [o.name for o in calipers])
assert len(calipers) == 4, [o.name for o in calipers]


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
body.name = "Exterminator_Body"
body.data.name = "Exterminator_Body"
# Drop any unused material slots left over from joining the split lamp meshes.
bpy.ops.object.material_slot_remove_unused()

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
print("Body materials:", [s.material.name if s.material else None for s in body.material_slots])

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


root = make_empty("Exterminator_Root")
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
        "Exterminator_Root",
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
        f"  NODE {obj.name:<22} parent={obj.parent.name if obj.parent else '-'} "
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
