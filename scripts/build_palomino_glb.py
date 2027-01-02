#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/palomino_special.glb` from the CC BY 4.0
"Palomino Special '67 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/palomino-special-67-low-poly-model-8419d645064e4b1699d970375e1c3cc7
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/palomino_special_67_-_low_poly_model.glb
Masked atlas copies: /tmp/opencode/batch_tex/palomino/
  - badges_masked.png / badges_normal_masked.png (only the "Bolt" emblem + used letter glyphs)
  - plates_masked.png (only the rear black plate used by the car)
  - bottom_masked.png (optional defensive mask; removes the unused "Void" label area)

What this script does:
  1. Imports the Sketchfab GLB, bakes world transforms and joins every static body part (body,
     hood, trunk, bumpers, suspension, glass, interior, lights, plate, badges) into one mesh.
  2. Leveling: source roll/pitch = 0; drops the model to z=0 (source floor at +0.001822 m),
     then rotates -90 deg around Z so front (+X) points to Blender -Y (glTF +Z / Babylon +Z)
     and the left side (+Y) to +X.
  3. Normalizes to metres: 4.50 m long, X/Y centred, wheels resting on z=0.
  4. Splits the shared `UCB_Lights_and_Glass` material per lamp mesh into
     Palomino_Light_Head / Palomino_Light_Brake / Palomino_Light_Reverse.
  5. Creates the hierarchy expected by `extractCarRig`:
       Palomino_Root
         BodyShell -> Palomino_Body
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
         Suspension_RL -> Wheel_RL
         Suspension_RR -> Wheel_RR
  6. Exports a temporary hi-res GLB and optimizes it with gltf-transform
     (webp + quantize + prune) into `public/models/palomino_special.glb`.
"""

from __future__ import annotations

import json
import math
import os
import re
import shutil
import struct
import subprocess
from typing import Iterable

import bpy
from mathutils import Matrix, Vector

SRC_GLB = "/home/wesley/Downloads/palomino_special_67_-_low_poly_model.glb"
MASK_DIR = "/tmp/opencode/batch_tex/palomino"
BADGE_ATLAS_MASKED = f"{MASK_DIR}/badges_masked.png"
BADGE_NORMAL_MASKED = f"{MASK_DIR}/badges_normal_masked.png"
PLATE_ATLAS_MASKED = f"{MASK_DIR}/plates_masked.png"
BOTTOM_ATLAS_MASKED = f"{MASK_DIR}/bottom_masked.png"
OUT_HIRES = "/tmp/opencode/build_palomino/palomino_rig_hires.glb"
OUT_FINAL = "/home/wesley/Documentos/challenger/public/models/palomino_special.glb"
TARGET_LENGTH = 4.50
SOURCE_ROLL_DEG = 0.0
SOURCE_FLOOR_SHIFT = 0.001822
WEBP_QUALITY = 85

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")

# ---------------------------------------------------------------------------
# 2. Swap texture atlases for sanitized masks (same dimensions/UVs)
# ---------------------------------------------------------------------------
def replace_material_image(mat_prefix: str, src_image_names: set[str], masked_path: str,
                           colorspace: str) -> None:
    if not os.path.exists(masked_path):
        print(f"WARNING: masked atlas {masked_path} not found, keeping original {mat_prefix} texture")
        return
    img = bpy.data.images.load(masked_path, check_existing=False)
    img.colorspace_settings.name = colorspace
    for mat in bpy.data.materials:
        if not mat.name.startswith(mat_prefix):
            continue
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and n.image.name in src_image_names:
                print(f"Mask swap: {mat.name}: {n.image.name} -> {masked_path}")
                n.image = img


# Carbadges: base color = Image_12, normal map = Image_13
replace_material_image("Carbadges_misc_U", {"Image_12"}, BADGE_ATLAS_MASKED, "sRGB")
replace_material_image("Carbadges_misc_U", {"Image_13"}, BADGE_NORMAL_MASKED, "Non-Color")
# Rear plate: base color = Image_11
replace_material_image("Numberplates_Misk_U", {"Image_11"}, PLATE_ATLAS_MASKED, "sRGB")
# Underbody/engine base color = Image_2 (optional defensive mask)
replace_material_image("UCB_BOTTOM_LT", {"Image_2"}, BOTTOM_ATLAS_MASKED, "sRGB")

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp material per lamp group so the runtime can drive
#     headlights, brake lights and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_MAT_PREFIXES = [
    ("PalominoSpecial67_Headlights_UCB", "Palomino_Light_Head"),
    ("PalominoSpecial67_Brakelights_UCB", "Palomino_Light_Brake"),
    ("PalominoSpecial67_Reverse_UCB", "Palomino_Light_Reverse"),
]
for obj in mesh_objects:
    for prefix, newname in LAMP_MAT_PREFIXES:
        if obj.name.startswith(prefix):
            for i, slot in enumerate(obj.material_slots):
                m = slot.material
                if m and m.name == "UCB_Lights_and_Glass":
                    dup = m.copy()
                    dup.name = newname
                    obj.data.materials[i] = dup
                    print(f"Split lamp material: {obj.name} -> {newname}")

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
body.name = "Palomino_Body"
body.data.name = "Palomino_Body"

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
print("Body material slots:", [s.material.name for s in body.material_slots])
has_color = any(
    len(o.data.color_attributes) > 0 for o in [body, *wheel_sources.values()]
)
print("Mesh has COLOR_0/color attributes:", has_color)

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


root = make_empty("Palomino_Root")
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
        "Palomino_Root",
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

# ---------------------------------------------------------------------------
# 8. Optimize with gltf-transform: webp + quantize (unless COLOR_0) + prune
# ---------------------------------------------------------------------------
def find_gltf_transform() -> str:
    p = shutil.which("gltf-transform")
    if p:
        return p
    cands = [
        "/home/wesley/.npm/_npx/a6797f7ff67bb1f2/node_modules/.bin/gltf-transform",
    ]
    import glob
    cands += sorted(
        glob.glob(os.path.expanduser("~/.npm/_npx/*/node_modules/.bin/gltf-transform")),
        key=os.path.getmtime,
        reverse=True,
    )
    for c in cands:
        if os.path.exists(c):
            return c
    raise RuntimeError("gltf-transform binary not found")


def glb_has_color0(path: str) -> bool:
    with open(path, "rb") as f:
        magic, version, length = struct.unpack("<III", f.read(12))
        assert magic == 0x46546C67, "not a GLB"
        chunk_len, chunk_type = struct.unpack("<II", f.read(8))
        assert chunk_type == 0x4E4F534A, "first chunk is not JSON"
        doc = json.loads(f.read(chunk_len).decode("utf-8"))
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if "COLOR_0" in prim.get("attributes", {}):
                return True
    return False


gt = find_gltf_transform()
work_dir = os.path.dirname(OUT_HIRES)
out_webp = os.path.join(work_dir, "palomino_webp.glb")
out_quant = os.path.join(work_dir, "palomino_quant.glb")

subprocess.run(
    [gt, "webp", OUT_HIRES, out_webp, "--quality", str(WEBP_QUALITY)],
    check=True,
)
last = out_webp
if glb_has_color0(OUT_HIRES):
    print("COLOR_0 detected -> skipping quantize")
else:
    subprocess.run([gt, "quantize", out_webp, out_quant], check=True)
    last = out_quant

os.makedirs(os.path.dirname(OUT_FINAL), exist_ok=True)
subprocess.run([gt, "prune", last, OUT_FINAL], check=True)
print("Exported final:", OUT_FINAL, os.path.getsize(OUT_FINAL))
