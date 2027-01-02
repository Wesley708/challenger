#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/doutrive_78.glb` from the CC BY 4.0
"Doutrive '78 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/doutrive-78-low-poly-model-30700a84311c4bea9ef722f0773ce92a
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/doutrive_78_-_low_poly_model.glb
Masked atlas copies: /tmp/opencode/car_pipeline/007_tex/
  - badges_masked.png  (Carbadges_misc_U base color = Image_12; material has no normal map)
  - plates_masked.png  (Numberplates_Misk_U base color = Image_11)
  - bottom_masked.png  (optional; not used: UCB_BOTTOM atlas has no third-party marks
                        and the JPEG source is lighter than the masked PNG)

What this script does:
  1. Imports the Sketchfab GLB, bakes world transforms and swaps the badge/plate atlases for
     the masked copies (only the emblems/plate this car actually uses survive).
  2. Splits the lamp materials per lamp mesh:
       Headlights_Glass (UCB_Lights_and_Glass_Transperent) -> Doutrive_Light_Head
       Brakelights / Blinkers / Reverse (UCB_Lights_and_Glass) ->
         Doutrive_Light_Brake / _Blinker / _Reverse
     The transparent Taillights_Glass covers are reassigned per face (by height) to the
     matching brake/reverse/blinker material so they light up with their lens.
     There are no front blinkers in the source (Blinkers mesh is rear-only).
  3. Isolates the 4 wheels (WheelStock_FL/FR/RL/RR), joins every static body part into
     `Doutrive_Body` (multi-material mesh), removes unused secondary UV layers.
  4. Levels the embedded +0.037280 deg roll and rotates -90 deg around Z so the source front
     (+X) points to Blender -Y (glTF +Z / Babylon +Z) and the source left (+Y) to +X.
  5. Normalizes to metres: 4.95 m long (source 4.703157 m, scale 1.052485), X/Y centred,
     wheels resting on z=0; wheel pivots on the geometric centre, track symmetrised.
  6. Creates the hierarchy expected by `extractCarRig`:
        Doutrive_Root
          BodyShell -> Doutrive_Body
          Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
          Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
          Suspension_RL -> Wheel_RL
          Suspension_RR -> Wheel_RR
  7. Exports a temporary hi-res GLB and optimizes it with gltf-transform
     (webp + quantize + prune) into `public/models/doutrive_78.glb`.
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

SRC_GLB = "/home/wesley/Downloads/doutrive_78_-_low_poly_model.glb"
MASK_DIR = "/tmp/opencode/car_pipeline/007_tex"
BADGE_ATLAS_MASKED = f"{MASK_DIR}/badges_masked.png"
PLATE_ATLAS_MASKED = f"{MASK_DIR}/plates_masked.png"
OUT_HIRES = "/tmp/opencode/car_pipeline/007_build/doutrive_rig_hires.glb"
OUT_FINAL = "/home/wesley/Documentos/challenger/public/models/doutrive_78.glb"
TARGET_LENGTH = 4.95
# Source GLB carries a +0.037280 deg roll around the front (+X import) axis.
ROLL_DEG = 0.037279920
WEBP_QUALITY = 85

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")

# ---------------------------------------------------------------------------
# 2. Swap texture atlases for sanitized masks (same dimensions / UVs)
# ---------------------------------------------------------------------------
def swap_images(mat_name: str, mapping: dict[str, str]) -> None:
    mat = bpy.data.materials.get(mat_name)
    if mat is None:
        raise RuntimeError(f"material not found: {mat_name}")
    tex_nodes = [n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
    print(f"Material {mat_name} texture nodes:", [(n.name, n.image.name) for n in tex_nodes])
    seen: set[str] = set()
    cache = None
    for n in tex_nodes:
        src = n.image.name
        base = src.split(".")[0]
        if base in mapping:
            path = mapping[base]
            if not os.path.exists(path):
                raise FileNotFoundError(f"masked atlas not found: {path}")
            if src not in seen:
                img = bpy.data.images.load(path, check_existing=False)
                img.colorspace_settings.name = "sRGB"
                seen.add(src)
                cache = img
            n.image = cache
            print(f"Mask swap: {mat_name}: {src} -> {path}")
    if not seen:
        raise RuntimeError(
            f"no image node replaced in {mat_name}: nodes had "
            f"{[n.image.name for n in tex_nodes if n.image]}"
        )


# Image_12 = Carbadges_misc_U, Image_11 = Numberplates_Misk_U.
swap_images("Carbadges_misc_U", {"Image_12": BADGE_ATLAS_MASKED})
swap_images("Numberplates_Misk_U", {"Image_11": PLATE_ATLAS_MASKED})

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp materials per lamp mesh so the runtime can drive
#     headlights, brake lights, indicators and reverse lamps independently.
# ---------------------------------------------------------------------------
def split_material_for(obj: bpy.types.Object, mat_name: str, new_name: str) -> bpy.types.Material:
    for i, slot in enumerate(obj.material_slots):
        m = slot.material
        if m and m.name == mat_name:
            dup = bpy.data.materials.get(new_name)
            if dup is None:
                dup = m.copy()
                dup.name = new_name
            obj.data.materials[i] = dup
            print(f"Split lamp material: {obj.name} -> {new_name}")
            return dup
    raise RuntimeError(f"material {mat_name} not found on {obj.name}")


lamp_objects: dict[str, bpy.types.Object] = {}
for obj in mesh_objects:
    base = obj.name
    if "Headlights_Glass" in base:
        lamp_objects["head"] = obj
        split_material_for(obj, "UCB_Lights_and_Glass_Transperent", "Doutrive_Light_Head")
    elif "Taillights_Glass" in base:
        lamp_objects["tailglass"] = obj
    elif "Brakelights" in base:
        lamp_objects["brake"] = obj
        split_material_for(obj, "UCB_Lights_and_Glass", "Doutrive_Light_Brake")
    elif "Blinkers" in base:
        lamp_objects["blinker"] = obj
        split_material_for(obj, "UCB_Lights_and_Glass", "Doutrive_Light_Blinker")
    elif "Reverse" in base:
        lamp_objects["reverse"] = obj
        split_material_for(obj, "UCB_Lights_and_Glass", "Doutrive_Light_Reverse")

print("Lamp meshes:", {k: v.name for k, v in lamp_objects.items()})
assert "head" in lamp_objects and "brake" in lamp_objects and "blinker" in lamp_objects and "reverse" in lamp_objects

# Defer Taillights_Glass cover reassignment until after normalization (needs scaled Y thresholds).

# ---------------------------------------------------------------------------
# 3. Isolate wheels, bake world transforms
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
# 4. Level the source roll and rotate -90 deg around Z:
#    p_blender = Rz(-90 deg) @ Rx(-ROLL_DEG) @ p_import
#    front +X -> -Y (glTF +Z), left +Y -> +X, roll about game Z removed.
# ---------------------------------------------------------------------------
src_xform = (
    Matrix.Rotation(math.radians(-90.0), 4, "Z")
    @ Matrix.Rotation(math.radians(-ROLL_DEG), 4, "X")
)
for obj in mesh_objects:
    obj.matrix_world = src_xform
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 5. Normalize to metres: TARGET_LENGTH long, X/Y centred, lowest point on z=0
# ---------------------------------------------------------------------------
all_pts = [v.co.copy() for o in mesh_objects for v in o.data.vertices]
mn_all = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
mx_all = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
SCALE = TARGET_LENGTH / (mx_all.y - mn_all.y)
SHIFT_PRE = Vector(((mn_all.x + mx_all.x) * 0.5, (mn_all.y + mx_all.y) * 0.5, mn_all.z))
print(
    f"Normalizing: srcLen={mx_all.y - mn_all.y:.6f} SCALE={SCALE:.6f} "
    f"SHIFT_PRE=({SHIFT_PRE.x:.5f},{SHIFT_PRE.y:.5f},{SHIFT_PRE.z:.6f}) "
    f"src bbox x[{mn_all.x:.4f},{mx_all.x:.4f}] y[{mn_all.y:.4f},{mx_all.y:.4f}] "
    f"z[{mn_all.z:.6f},{mx_all.z:.4f}]"
)
norm_xform = Matrix.Scale(SCALE, 4) @ Matrix.Translation(-SHIFT_PRE)
for obj in mesh_objects:
    obj.matrix_world = norm_xform
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# 2c. Reassign the transparent Taillights_Glass covers per face by height
#     (scaled game Y): blinker < 0.55745, reverse 0.55745..0.62255, brake > 0.62255.
tg = lamp_objects.get("tailglass")
if tg is not None:
    mats = {
        "brake": bpy.data.materials["Doutrive_Light_Brake"],
        "reverse": bpy.data.materials["Doutrive_Light_Reverse"],
        "blinker": bpy.data.materials["Doutrive_Light_Blinker"],
    }
    old_mat = tg.material_slots[0].material
    for m in mats.values():
        tg.data.materials.append(m)
    names = [s.material.name for s in tg.material_slots]
    idx_brake = names.index("Doutrive_Light_Brake")
    idx_reverse = names.index("Doutrive_Light_Reverse")
    idx_blinker = names.index("Doutrive_Light_Blinker")
    y_lo = 0.55745 * SCALE
    y_hi = 0.62255 * SCALE
    for poly in tg.data.polygons:
        cz = sum(tg.data.vertices[vi].co.z for vi in poly.vertices) / len(poly.vertices)
        if cz >= y_hi:
            poly.material_index = idx_brake
        elif cz >= y_lo:
            poly.material_index = idx_reverse
        else:
            poly.material_index = idx_blinker
    # Remove unused original transparent slot (index 0) by compacting slots.
    tg.data.materials.clear()
    ordered = [mats["brake"], mats["reverse"], mats["blinker"]]
    for m in ordered:
        tg.data.materials.append(m)
    remap = {idx_brake: 0, idx_reverse: 1, idx_blinker: 2}
    # polygon indices referenced old slot positions (1..3); recompute from height again.
    for poly in tg.data.polygons:
        cz = sum(tg.data.vertices[vi].co.z for vi in poly.vertices) / len(poly.vertices)
        if cz >= y_hi:
            poly.material_index = 0
        elif cz >= y_lo:
            poly.material_index = 1
        else:
            poly.material_index = 2
    print("Reassigned Taillights_Glass covers -> brake/reverse/blinker materials; old:", old_mat.name)

# Wheel pivots at their own geometric centre; symmetrise the small source
# left/right track discrepancy around x = 0 (0.23 mm).
wheel_centers: dict[str, Vector] = {}
for key, wheel in wheel_sources.items():
    pts = [wheel.matrix_world @ v.co for v in wheel.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    wheel_centers[key] = (mn + mx) * 0.5
mean_half_track = sum(abs(c.x) for c in wheel_centers.values()) / 4.0
for key, wheel in wheel_sources.items():
    center = wheel_centers[key].copy()
    target_x = mean_half_track if key.endswith("L") else -mean_half_track
    dx = target_x - center.x
    if abs(dx) > 1e-9:
        for v in wheel.data.vertices:
            v.co.x += dx
        center.x = target_x
    pts = [wheel.matrix_world @ v.co for v in wheel.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    bpy.ops.object.select_all(action="DESELECT")
    wheel.select_set(True)
    bpy.context.view_layer.objects.active = wheel
    bpy.context.scene.cursor.location = center
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    wheel.name = f"Wheel_{key}"
    wheel.data.name = f"Wheel_{key}_Mesh"
    wheel_centers[key] = center
    print(
        f"Wheel_{key}: shift_dx={dx:+.5f} center=({center.x:.5f}, {center.y:.5f}, {center.z:.5f}) "
        f"halfTrack={mean_half_track:.5f} radius={(mx.z - mn.z) * 0.5:.5f} "
        f"minZ={mn.z:.6f} size=({mx.x - mn.x:.4f},{mx.y - mn.y:.4f},{mx.z - mn.z:.4f})"
    )

# Join every static body part into one multi-material mesh.
bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
preferred = [
    o for o in body_parts if o.name.startswith("DOUTRIVE78_Body_DOUTRIVE78_bodymat_0")
]
active_body = preferred[0] if preferred else body_parts[0]
bpy.context.view_layer.objects.active = active_body
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Doutrive_Body"
body.data.name = "Doutrive_Body"
body.location = (0.0, 0.0, 0.0)

body_pts = [body.matrix_world @ v.co for v in body.data.vertices]
print(
    "Body bbox metres (Blender): x", round(min(p.x for p in body_pts), 4), round(max(p.x for p in body_pts), 4),
    "y", round(min(p.y for p in body_pts), 4), round(max(p.y for p in body_pts), 4),
    "z", round(min(p.z for p in body_pts), 4), round(max(p.z for p in body_pts), 4),
)
print(f"Body: {len(body.data.polygons)} faces, {len(body.material_slots)} material slots")
print("Body material slots:", [s.material.name for s in body.material_slots])
has_color = any(len(o.data.color_attributes) > 0 for o in [body, *wheel_sources.values()])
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


root = make_empty("Doutrive_Root")
body_shell = make_empty("BodyShell")
attach(body_shell, root)
attach(body, body_shell)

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
    "Doutrive_Root",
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
        f"  NODE {obj.name:<16} parent={obj.parent.name if obj.parent else '-'} "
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
    cands = [
        "/home/wesley/.npm/_npx/a6797f7ff67bb1f2/node_modules/.bin/gltf-transform",
    ]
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
out_webp = os.path.join(work_dir, "doutrive_webp.glb")
out_quant = os.path.join(work_dir, "doutrive_quant.glb")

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
