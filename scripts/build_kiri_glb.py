#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/kiri_86.glb` from the CC BY 4.0
"Kiri '86 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/kiri-86-low-poly-model-5c17c582ef9549798f694b660feea42a
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/kiri_86_-_low_poly_model.glb
Masked atlases: /tmp/opencode/batch_tex/kiri/

What this script does:
  1. Imports the Sketchfab GLB, swaps in the masked badge (base + normal), plate and
     underbody atlases (the original badge/plate sheets contain third-party/parody
     emblems and US-state plates not used by this car; only the UV-covered islands
     are kept). The shared `Image_2` atlas used by both `UCB_BOTTOM_GT` and
     `UCB_Interior_Trim` is replaced globally by the union mask
     `bottom_shared_UCB_Interior_Trim_masked.png`, which preserves both materials' UVs.
  2. Splits the shared lamp material per lamp group so the runtime can drive
     headlights, brake lights, indicators and reverse lamps independently:
     `Kiri_Light_Head`, `Kiri_Light_Brake`, `Kiri_Light_Blinker`, `Kiri_Light_Reverse`.
  3. Isolates the four wheels (native names `kiri86_Wheel_{FL,FR,RL,RR}_RB1c_Tire_1k_0`),
     bakes world transforms and joins every static body part (body, bumpers, hood, trunk,
     glass, interior, lights, plates, badges, underbody) into one mesh `Kiri_Body`.
  4. Levels the embedded +0.057 deg roll (Rx(-0.05702 deg), left side higher), drops the
     model onto z=0, then rotates -90 deg around Z so the front (+X) points to Blender -Y
     (glTF +Z / Babylon +Z) and the left side (+Y) to +X.
  5. Normalizes to metres: 4.40 m long, X/Z (glTF) centred, wheels resting on y=0.
  6. Creates the hierarchy expected by `extractCarRig`:
       Kiri_Root
         BodyShell -> Kiri_Body
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
         Suspension_RL -> Wheel_RL
         Suspension_RR -> Wheel_RR
  7. Exports a temporary hi-res GLB (`/tmp/opencode/build_kiri/kiri_rig_hires.glb`);
     optimize externally with gltf-transform (webp, quantize, prune, plus a
     textures-only dedup pass) into `public/models/kiri_86.glb` (skipping
     quantize if COLOR_0 exists). `asset.extras` credits are re-attached to the
     final GLB.
"""

from __future__ import annotations

import math
import os
import re
from typing import Iterable

import bpy
from mathutils import Matrix, Vector

MASKS_DIR = "/tmp/opencode/batch_tex/kiri"
SRC_GLB = "/home/wesley/Downloads/kiri_86_-_low_poly_model.glb"
OUT_HIRES = "/tmp/opencode/build_kiri/kiri_rig_hires.glb"
TARGET_LENGTH = 4.40
# Roll measured from the 4 wheel centres: +0.05702 deg (left side higher).
# Leveling is Rx(-roll), matching the template's SOURCE_ROLL_DEG convention.
SOURCE_ROLL_DEG = -0.05702
# Final normalization puts the lowest point on z=0, so an extra floor shift is unnecessary.
SOURCE_FLOOR_SHIFT = 0.0

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")

# ---------------------------------------------------------------------------
# 2. Swap in the masked atlases (badges base + normal, plates, shared bottom/interior)
# ---------------------------------------------------------------------------
_loaded_images: dict[str, bpy.types.Image] = {}


def load_mask(filename: str, colorspace: str) -> bpy.types.Image:
    path = os.path.join(MASKS_DIR, filename)
    if path not in _loaded_images:
        if not os.path.exists(path):
            raise FileNotFoundError(path)
        img = bpy.data.images.load(path, check_existing=False)
        img.colorspace_settings.name = colorspace
        _loaded_images[path] = img
        print(f"Loaded mask {filename}: size={tuple(img.size)} colorspace={colorspace}")
    return _loaded_images[path]


def swap_image_in_material(mat_name: str, src_image_name: str, mask_filename: str, colorspace: str) -> int:
    mat = bpy.data.materials.get(mat_name)
    if mat is None:
        raise RuntimeError(f"Material not found: {mat_name}")
    if not mat.use_nodes or mat.node_tree is None:
        raise RuntimeError(f"Material has no node tree: {mat_name}")
    new_img = load_mask(mask_filename, colorspace)
    changed = 0
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE" and node.image and node.image.name == src_image_name:
            node.image = new_img
            changed += 1
            print(f"Mask swap: {mat_name}: {src_image_name} -> {mask_filename} ({node.name})")
    if changed == 0:
        raise RuntimeError(f"No image node {src_image_name} found in material {mat_name}")
    return changed


# Badges: base color image[8] -> Image_8, normal image[9] -> Image_9 (Kiri also has a normal map).
swap_image_in_material("Carbadges_misc_U", "Image_8", "badges_masked.png", "sRGB")
swap_image_in_material("Carbadges_misc_U", "Image_9", "badges_normal_masked.png", "Non-Color")

# Plates: base color image[7] -> Image_7 (512x512).
swap_image_in_material("Numberplates_Misk_U", "Image_7", "plates_masked.png", "sRGB")

# Shared base color image[2] -> Image_2, used by BOTH UCB_BOTTOM_GT and UCB_Interior_Trim.
# Apply the union mask globally so neither material loses its UV-covered pixels, and only
# one copy of the image is kept in the final GLB.
SHARED_BOTTOM_MASK = "bottom_shared_UCB_Interior_Trim_masked.png"
for shared_mat in ("UCB_BOTTOM_GT", "UCB_Interior_Trim"):
    swap_image_in_material(shared_mat, "Image_2", SHARED_BOTTOM_MASK, "sRGB")

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp material per lamp group so the runtime can drive
#     headlights, brake lights, indicators and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_MAT_PREFIXES = [
    ("kiri86_Headlights_UCB", "Kiri_Light_Head"),
    ("kiri86_Brakelights001_UCB", "Kiri_Light_Brake"),
    ("kiri86_Blinkers_UCB", "Kiri_Light_Blinker"),
    ("kiri86_Reverse_UCB", "Kiri_Light_Reverse"),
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
    m = re.search(r"(?:Wheels?Stock|Wheel)_(FL|FR|RL|RR)", obj.name)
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
body.name = "Kiri_Body"
body.data.name = "Kiri_Body"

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


root = make_empty("Kiri_Root")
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
        "Kiri_Root",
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
        f"  NODE {obj.name:<18} parent={obj.parent.name if obj.parent else '-'} "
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
