#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/coupe_33_hot_rod.glb` from the CC BY 4.0
"Coupe '33 Hot Rod #3 - Low Poly Model" by Daniel Zhabotinsky (item #013, game id `hotrod33`).

Source: https://sketchfab.com/3d-models/coupe-33-hot-rod-3-low-poly-model-cb5b519024c7472895ef10a8663fb533
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/coupe_33_hot_rod_3_-_low_poly_model.glb
Masked atlas copies: /tmp/opencode/car_pipeline/013_tex/
  - badges_masked.png  -> material Carbadges_misc_U   (source Image_12, 1024x1024 RGBA)
  - plates_masked.png  -> material Numberplates_Misk_U (source Image_11, 512x512 RGBA)
  NOTE: image indices differ from item #001 (Image_11 = plates, Image_12 = badges here).
  UCB_BOTTOM (Image_3) has no real brand marks -> original JPEG kept (Image_4/5 preserved).

What this script does:
  1. Imports the Sketchfab GLB, swaps the badge/plate atlases for the masked copies.
  2. Splits the shared opaque lamp material `UCB_Lights_and_Glass` into
     `Hotrod33_Light_Head` (Headlights) and `Hotrod33_Light_Brake` (Brakelights).
     The source has NO blinker / reverse geometry, so no _Blinker/_Reverse is created.
  3. Drops the second, overlapping hood variant: keeps `HoodStock` + `hoodStock_inner`
     (classic closed hood) and deletes `HoodCutted` + `hoodCutted_inner`.
  4. Isolates the 4 staggered wheels (`HOTROD_33_WheelBlades_{FL,FR,RL,RR}`), bakes world
     transforms, drops unused secondary UV sets.
  5. Applies the game frame: floor shift dz = -0.037608 m (source front tyres at +0.037608),
     then rotates -90 deg around Z so front (+X) -> glTF +Z and left (+Y) -> +X.
     Native length is kept (scale 1.0, 4.275777 m); embedded pitch 0.0352 deg is negligible.
  6. Centers X/Z on the bounding box, floor at z=0, wheel pivots on their geometric centres,
     and symmetrises the ~0.1-0.2 mm left/right wheel offset per axle.
  7. Joins every static body part (minus lights and wheels) into `Hotrod33_Body` and builds
     the hierarchy expected by `extractCarRig`:
       Hotrod33_Root
         BodyShell -> Hotrod33_Body, Hotrod33_Light_Head, Hotrod33_Light_Brake
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
         Suspension_RL -> Wheel_RL
         Suspension_RR -> Wheel_RR
  8. Exports a temporary hi-res GLB and optimizes it with gltf-transform
     (webp q85 + quantize if no COLOR_0 + prune) into `public/models/coupe_33_hot_rod.glb`.
"""

from __future__ import annotations

import glob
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

SRC_GLB = "/home/wesley/Downloads/coupe_33_hot_rod_3_-_low_poly_model.glb"
MASK_DIR = "/tmp/opencode/car_pipeline/013_tex"
BADGE_ATLAS_MASKED = f"{MASK_DIR}/badges_masked.png"
PLATE_ATLAS_MASKED = f"{MASK_DIR}/plates_masked.png"
OUT_HIRES = "/tmp/opencode/car_pipeline/013_build/hotrod33_rig_hires.glb"
OUT_FINAL = "/home/wesley/Documentos/challenger/public/models/coupe_33_hot_rod.glb"
FLOOR_SHIFT_Z = -0.037608  # source min up-axis (+Z Blender) = +0.037608 m
TARGET_LENGTH = 4.275777   # native length, scale = 1.0
WEBP_QUALITY = 85

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")
assert len(mesh_objects) == 28, len(mesh_objects)


# ---------------------------------------------------------------------------
# 2. Swap texture atlases for sanitized masks (same dimensions / UVs)
# ---------------------------------------------------------------------------
def swap_images(mat_name: str, expected_image: str, masked_path: str) -> None:
    mat = bpy.data.materials.get(mat_name)
    if mat is None:
        raise RuntimeError(f"material not found: {mat_name}")
    if not os.path.exists(masked_path):
        raise FileNotFoundError(f"masked atlas not found: {masked_path}")
    tex_nodes = [n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
    print(f"Material {mat_name} texture nodes:", [(n.name, n.image.name) for n in tex_nodes])
    img = None
    hit = False
    for n in tex_nodes:
        src = n.image.name
        base = src.split(".")[0]
        if base == expected_image:
            if img is None:
                img = bpy.data.images.load(masked_path, check_existing=False)
                img.colorspace_settings.name = "sRGB"
            n.image = img
            hit = True
            print(f"Mask swap: {mat_name}: {src} -> {masked_path}")
    if not hit:
        raise RuntimeError(
            f"{expected_image} not found in {mat_name}: {[n.image.name for n in tex_nodes if n.image]}"
        )


# 013 numbering: Image_12 = Carbadges_misc_U, Image_11 = Numberplates_Misk_U
swap_images("Carbadges_misc_U", "Image_12", BADGE_ATLAS_MASKED)
swap_images("Numberplates_Misk_U", "Image_11", PLATE_ATLAS_MASKED)

# ---------------------------------------------------------------------------
# 2b. Split the shared opaque lamp material per lamp mesh (head / brake only;
#     the source has no blinker or reverse geometry).
# ---------------------------------------------------------------------------
LAMP_PATTERNS = [
    (re.compile(r"Headlights_UCB_Lights_and_Glass_0$", re.I), "Hotrod33_Light_Head"),
    (re.compile(r"Brakelights_UCB_Lights_and_Glass_0$", re.I), "Hotrod33_Light_Brake"),
]
split_count = 0
for obj in mesh_objects:
    for i, slot in enumerate(obj.material_slots):
        m = slot.material
        if not m or m.name != "UCB_Lights_and_Glass":
            continue
        for pat, newname in LAMP_PATTERNS:
            if pat.search(obj.name):
                dup = m.copy()
                dup.name = newname
                obj.data.materials[i] = dup
                split_count += 1
                print(f"Split lamp material: {obj.name} -> {newname}")
                break
print(f"Split {split_count} lamp material slots")
assert split_count == 2, split_count

# ---------------------------------------------------------------------------
# 2c. Drop the unused overlapping hood variant (keep HoodStock).
# ---------------------------------------------------------------------------
DROP_PATTERNS = [
    re.compile(r"HoodCutted_", re.I),
    re.compile(r"hoodCutted_inner_", re.I),
]
dropped = []
kept_objects = []
for obj in mesh_objects:
    if any(p.search(obj.name) for p in DROP_PATTERNS):
        dropped.append(obj.name)
        bpy.data.objects.remove(obj, do_unlink=True)
    else:
        kept_objects.append(obj)
print("Dropped hood variant objects:", dropped)
assert len(dropped) == 2, dropped
mesh_objects = kept_objects

# ---------------------------------------------------------------------------
# 3. Classify wheels / lights / body and bake world transforms
# ---------------------------------------------------------------------------
wheel_sources: dict[str, bpy.types.Object] = {}
light_head: bpy.types.Object | None = None
light_brake: bpy.types.Object | None = None
body_parts: list[bpy.types.Object] = []
for obj in mesh_objects:
    m = re.search(r"WheelBlades_(FL|FR|RL|RR)_", obj.name)
    if m:
        wheel_sources[m.group(1)] = obj
    elif "Headlights_UCB_Lights_and_Glass_0" in obj.name:
        light_head = obj
    elif "Brakelights_UCB_Lights_and_Glass_0" in obj.name:
        light_brake = obj
    else:
        body_parts.append(obj)

assert set(wheel_sources.keys()) == {"FL", "FR", "RL", "RR"}, wheel_sources.keys()
assert light_head is not None and light_brake is not None
print("Wheels:", {k: v.name for k, v in wheel_sources.items()})
print("Lights:", light_head.name, "|", light_brake.name)


def apply_world(obj: bpy.types.Object, *, location: bool = True) -> None:
    mw = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = mw
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=location, rotation=True, scale=True)


for obj in mesh_objects:
    apply_world(obj, location=True)

# Drop unused secondary UV sets (only TEXCOORD_0 is sampled by any material).
for obj in mesh_objects:
    while len(obj.data.uv_layers) > 1:
        obj.data.uv_layers.remove(obj.data.uv_layers[-1])

# ---------------------------------------------------------------------------
# 4. Floor shift + rotate -90 deg around Z:
#    front +X -> -Y (glTF +Z), left +Y -> +X, up +Z unchanged.
# ---------------------------------------------------------------------------
src_xform = Matrix.Rotation(math.radians(-90.0), 4, "Z") @ Matrix.Translation(
    (0.0, 0.0, FLOOR_SHIFT_Z)
)
for obj in mesh_objects:
    obj.matrix_world = src_xform @ obj.matrix_world
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 5. Normalize: native length (scale 1.0), X/Y centred, lowest point on z=0
# ---------------------------------------------------------------------------
all_pts = [v.co.copy() for o in mesh_objects for v in o.data.vertices]
mn_all = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
mx_all = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
src_len = mx_all.y - mn_all.y
SCALE = TARGET_LENGTH / src_len
SHIFT_PRE = Vector(((mn_all.x + mx_all.x) * 0.5, (mn_all.y + mx_all.y) * 0.5, mn_all.z))
print(
    f"Normalizing: srcLen={src_len:.6f} SCALE={SCALE:.6f} "
    f"SHIFT_PRE=({SHIFT_PRE.x:.5f},{SHIFT_PRE.y:.5f},{SHIFT_PRE.z:.6f}) "
    f"src bbox x[{mn_all.x:.4f},{mx_all.x:.4f}] y[{mn_all.y:.4f},{mx_all.y:.4f}] "
    f"z[{mn_all.z:.6f},{mx_all.z:.4f}]"
)
norm_xform = Matrix.Scale(SCALE, 4) @ Matrix.Translation(-SHIFT_PRE)
for obj in mesh_objects:
    obj.matrix_world = norm_xform @ obj.matrix_world
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# Wheel pivots at their geometric centre; symmetrise the sub-mm source offset per axle.
wheel_centers: dict[str, Vector] = {}
for key, wheel in wheel_sources.items():
    pts = [wheel.matrix_world @ v.co for v in wheel.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    wheel_centers[key] = (mn + mx) * 0.5
for axle in ("F", "R"):
    keys = (f"{axle}L", f"{axle}R")
    mean_half_track = sum(abs(wheel_centers[k].x) for k in keys) / 2.0
    for k in keys:
        center = wheel_centers[k].copy()
        target_x = mean_half_track if k.endswith("L") else -mean_half_track
        dx = target_x - center.x
        if abs(dx) > 1e-9:
            for v in wheel_sources[k].data.vertices:
                v.co.x += dx
            center.x = target_x
        wheel_centers[k] = center

for key, wheel in wheel_sources.items():
    center = wheel_centers[key]
    pts = [v.co.copy() for v in wheel.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    bpy.ops.object.select_all(action="DESELECT")
    wheel.select_set(True)
    bpy.context.view_layer.objects.active = wheel
    bpy.context.scene.cursor.location = center
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    wheel.name = f"Wheel_{key}"
    wheel.data.name = f"Wheel_{key}_Mesh"
    # Game frame (x left, y up, z front) from Blender frame (x left, y back, z up)
    print(
        f"Wheel_{key}: game_center=({center.x:.5f}, {center.z:.5f}, {-center.y:.5f}) "
        f"radius={(mx.z - mn.z) * 0.5:.5f} halfW={(mx.x - mn.x) * 0.5:.5f} "
        f"minZ={mn.z:.6f} size=({mx.x - mn.x:.4f},{mx.y - mn.y:.4f},{mx.z - mn.z:.4f})"
    )

# Join every static body part (lights stay separate) into one multi-material mesh.
bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
preferred = [o for o in body_parts if o.name.startswith("HOTROD_33A_body_HOTROD_33_bodymat_0")]
active_body = preferred[0] if preferred else body_parts[0]
bpy.context.view_layer.objects.active = active_body
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Hotrod33_Body"
body.data.name = "Hotrod33_Body"
body.location = (0.0, 0.0, 0.0)

light_head.name = "Hotrod33_Light_Head"
light_head.data.name = "Hotrod33_Light_Head"
light_brake.name = "Hotrod33_Light_Brake"
light_brake.data.name = "Hotrod33_Light_Brake"

body_pts = [body.matrix_world @ v.co for v in body.data.vertices]
print(
    "Body bbox metres (Blender): x", round(min(p.x for p in body_pts), 4), round(max(p.x for p in body_pts), 4),
    "y", round(min(p.y for p in body_pts), 4), round(max(p.y for p in body_pts), 4),
    "z", round(min(p.z for p in body_pts), 4), round(max(p.z for p in body_pts), 4),
)
print(f"Body: {len(body.data.polygons)} faces, {len(body.material_slots)} material slots")
print("Body material slots:", [s.material.name for s in body.material_slots])
print(f"Lights: head {len(light_head.data.polygons)} faces / brake {len(light_brake.data.polygons)} faces")
total_tris = len(body.data.polygons) + len(light_head.data.polygons) + len(light_brake.data.polygons) + sum(
    len(w.data.polygons) for w in wheel_sources.values()
)
print("Total faces:", total_tris)
has_color = any(len(o.data.color_attributes) > 0 for o in [body, light_head, light_brake, *wheel_sources.values()])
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


root = make_empty("Hotrod33_Root")
body_shell = make_empty("BodyShell")
attach(body_shell, root)
attach(body, body_shell)
attach(light_head, body_shell)
attach(light_brake, body_shell)

for key, wheel in wheel_sources.items():
    wc = wheel_centers[key].copy()
    susp = make_empty(f"Suspension_{key}", wc)
    attach(susp, root)
    if key.startswith("F"):
        knuckle = make_empty(f"SteerKnuckle_{key}", wc)
        attach(knuckle, susp)
        attach(wheel, knuckle)
    else:
        attach(wheel, susp)

KEEP_EMPTIES = {
    "Hotrod33_Root",
    "BodyShell",
    "Suspension_FL",
    "Suspension_FR",
    "Suspension_RL",
    "Suspension_RR",
    "SteerKnuckle_FL",
    "SteerKnuckle_FR",
}
for obj in list(bpy.context.scene.objects):
    if obj.type == "EMPTY" and obj.name not in KEEP_EMPTIES:
        bpy.data.objects.remove(obj, do_unlink=True)

bpy.context.view_layer.update()
for obj in bpy.context.scene.objects:
    print(
        f"  NODE {obj.name:<20} parent={obj.parent.name if obj.parent else '-'} "
        f"loc={tuple(round(v, 4) for v in obj.location)} type={obj.type}"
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
    cands = sorted(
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
out_webp = os.path.join(work_dir, "hotrod33_webp.glb")
out_quant = os.path.join(work_dir, "hotrod33_quant.glb")

# NOTE: do NOT run `gltf-transform dedup` here: it merges the two lamp materials
# (Hotrod33_Light_Head and Hotrod33_Light_Brake share the same texture and factors),
# which would make the runtime unable to drive headlights and brake lights separately.
subprocess.run([gt, "webp", OUT_HIRES, out_webp, "--quality", str(WEBP_QUALITY)], check=True)
last = out_webp
if glb_has_color0(OUT_HIRES):
    print("COLOR_0 detected -> skipping quantize")
else:
    subprocess.run([gt, "quantize", out_webp, out_quant], check=True)
    last = out_quant

os.makedirs(os.path.dirname(OUT_FINAL), exist_ok=True)
subprocess.run([gt, "prune", last, OUT_FINAL], check=True)
print("Exported final:", OUT_FINAL, os.path.getsize(OUT_FINAL))
