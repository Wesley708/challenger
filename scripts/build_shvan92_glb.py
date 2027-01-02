#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/shvan_92.glb` from the CC BY 4.0
"Shvan '92 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/shvan-92-low-poly-model-09d718c9cf72401b8534d265a06a803f
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/shvan_92_-_low_poly_model.glb
Masked atlas copies: /tmp/opencode/car_pipeline/010_tex/
  - badges_masked.png  (Carbadges_misc_U base color = Image_12; material has no normal map)
  - plates_masked.png  (Numberplates_Misk_U base color = Image_11)
  - bottom_masked.png  (optional; not used: UCB_BOTTOM atlas has no third-party marks and
                        the JPEG source is lighter than the masked PNG)

What this script does:
  1. Imports the Sketchfab GLB, bakes world transforms and swaps the badge/plate atlases for
     the masked copies (only the emblems/plate this car actually uses survive).
  2. Splits the shared lamp material `UCB_Lights_and_Glass` per lamp mesh into
     Shvan92_Light_Head / _Brake / _Blinker / _Reverse (the transparent
     `Headlights_Glass` covers stay on the glass material).
  3. Isolates the 4 wheels by position (the source has two nodes named `Shvan92_WheelStock_RL`,
     one of them is really the rear-right wheel), drops unused secondary UV sets and joins
     every static body part into `Shvan92_Body` (multi-material mesh).
  4. De-rolls the +0.4161 deg body roll around the longitudinal axis (left tyres sit 12.0 mm
     higher than the right ones in the source), then rotates -90 deg around Z so the source
     front (+X) points to Blender -Y (glTF +Z / Babylon +Z) and the source left (+Y) to +X.
  5. Normalizes to metres: 5.184 m length (scale ~1.0581, same family target as the Shvan 92
     Traveller), X/Z centred, wheels resting on z=0; wheel pivots on the geometric centre,
     track symmetrised.
  6. Creates the hierarchy expected by `extractCarRig`:
         Shvan92_Root
           BodyShell -> Shvan92_Body
           Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
           Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
           Suspension_RL -> Wheel_RL
           Suspension_RR -> Wheel_RR
  7. Exports a temporary hi-res GLB and optimizes it with gltf-transform
     (webp + quantize + prune) into `public/models/shvan_92.glb`.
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

SRC_GLB = "/home/wesley/Downloads/shvan_92_-_low_poly_model.glb"
MASK_DIR = "/tmp/opencode/car_pipeline/010_tex"
BADGE_ATLAS_MASKED = f"{MASK_DIR}/badges_masked.png"
PLATE_ATLAS_MASKED = f"{MASK_DIR}/plates_masked.png"
OUT_HIRES = "/tmp/opencode/car_pipeline/010_build/shvan92_rig_hires.glb"
OUT_FINAL = "/home/wesley/Documentos/challenger/public/models/shvan_92.glb"
TARGET_LENGTH = 5.184  # source native 4.8991 m -> scale ~1.0581 (same target as Shvan Traveller)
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
        raise RuntimeError(f"no image node replaced in {mat_name}")


swap_images("Carbadges_misc_U", {"Image_12": BADGE_ATLAS_MASKED})
swap_images("Numberplates_Misk_U", {"Image_11": PLATE_ATLAS_MASKED})

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp material per lamp mesh so the runtime can drive
#     headlights, brake lights, indicators and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_MAT_PREFIXES = [
    ("Shvan92_Headlights_UCB", "Shvan92_Light_Head"),
    ("Shvan92_Brakelights_UCB", "Shvan92_Light_Brake"),
    ("Shvan92_Blinkers_UCB", "Shvan92_Light_Blinker"),
    ("Shvan92_Reverse_UCB", "Shvan92_Light_Reverse"),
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
# 3. Isolate wheels and bake world transforms
# ---------------------------------------------------------------------------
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

# Drop the imported Sketchfab wrapper empties so mesh names never collide with them.
for obj in list(bpy.context.scene.objects):
    if obj.type == "EMPTY":
        bpy.data.objects.remove(obj, do_unlink=True)


def obj_bbox_center(obj: bpy.types.Object) -> Vector:
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return (mn + mx) * 0.5


# ---------------------------------------------------------------------------
# 4a. De-roll: measure the left/right wheel height difference (source frame:
#     front +X, left +Y, up +Z) and rotate by -roll about the longitudinal X axis.
# ---------------------------------------------------------------------------
wheel_candidates = [
    o for o in mesh_objects
    if o.name.startswith("Shvan92_WheelStock_")
]
assert len(wheel_candidates) == 4, [o.name for o in wheel_candidates]
print("Wheel source objects:", [o.name for o in wheel_candidates])
pre_centers = [(o, obj_bbox_center(o)) for o in wheel_candidates]
left = [c for _, c in pre_centers if c.y > 0.0]
right = [c for _, c in pre_centers if c.y < 0.0]
assert len(left) == 2 and len(right) == 2, pre_centers
dz = sum(c.z for c in left) / 2.0 - sum(c.z for c in right) / 2.0
dy_avg = abs((sum(c.y for c in left) / 2.0) - (sum(c.y for c in right) / 2.0))
roll = math.atan2(dz, dy_avg)
print(f"Measured source roll: {math.degrees(roll):.4f} deg (dz={dz:.5f} m over half-track span {dy_avg:.5f} m)")
deroll = Matrix.Rotation(-roll, 4, "X")
for obj in mesh_objects:
    obj.matrix_world = deroll
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 4b. Rotate -90 deg around Z: source front +X -> Blender -Y (glTF +Z), left +Y -> +X.
# ---------------------------------------------------------------------------
src_xform = Matrix.Rotation(math.radians(-90.0), 4, "Z")
for obj in mesh_objects:
    obj.matrix_world = src_xform
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 5. Normalize to metres: 5.184 m long, X/Y centred, lowest point on z=0
# ---------------------------------------------------------------------------
all_pts = [v.co.copy() for o in mesh_objects for v in o.data.vertices]
mn_all = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
mx_all = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
SCALE = TARGET_LENGTH / (mx_all.y - mn_all.y)
SHIFT_PRE = Vector(((mn_all.x + mx_all.x) * 0.5, (mn_all.y + mx_all.y) * 0.5, mn_all.z))
print(
    f"Normalizing: srcLen={mx_all.y - mn_all.y:.4f} SCALE={SCALE:.6f} "
    f"SHIFT_PRE=({SHIFT_PRE.x:.4f},{SHIFT_PRE.y:.4f},{SHIFT_PRE.z:.5f}) "
    f"src bbox x[{mn_all.x:.3f},{mx_all.x:.3f}] y[{mn_all.y:.3f},{mx_all.y:.3f}] "
    f"z[{mn_all.z:.5f},{mn_all.z:.3f}]"
)
norm_xform = Matrix.Scale(SCALE, 4) @ Matrix.Translation(-SHIFT_PRE)
for obj in mesh_objects:
    obj.matrix_world = norm_xform
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# Classify wheels by position (Blender frame: x = left(+), y = front(-), z = up).
wheel_sources: dict[str, bpy.types.Object] = {}
body_parts: list[bpy.types.Object] = []
for obj in mesh_objects:
    if obj.name.startswith("Shvan92_WheelStock_"):
        c = obj_bbox_center(obj)
        side = "L" if c.x > 0.0 else "R"
        axle = "F" if c.y < 0.0 else "R"
        key = f"{axle}{side}"
        assert key not in wheel_sources, f"duplicate wheel slot {key}: {obj.name}"
        wheel_sources[key] = obj
    else:
        body_parts.append(obj)

assert set(wheel_sources.keys()) == {"FL", "FR", "RL", "RR"}, wheel_sources.keys()
print("Wheels:", {k: v.name for k, v in wheel_sources.items()})

# Wheel pivots at their own geometric centre; symmetrise the left/right track.
wheel_centers: dict[str, Vector] = {}
for key, wheel in wheel_sources.items():
    wheel_centers[key] = obj_bbox_center(wheel)
print("Wheel centres pre-symmetrise:", {k: tuple(round(v, 5) for v in c) for k, c in wheel_centers.items()})
mean_half_track = (
    abs(wheel_centers["FL"].x)
    + abs(wheel_centers["FR"].x)
    + abs(wheel_centers["RL"].x)
    + abs(wheel_centers["RR"].x)
) / 4.0
for key, wheel in wheel_sources.items():
    center = wheel_centers[key].copy()
    center.x = mean_half_track if key.endswith("L") else -mean_half_track
    # Shift the wheel geometry so its geometric centre coincides with the symmetrised pivot.
    delta = center - wheel_centers[key]
    if delta.length > 0.0:
        for v in wheel.data.vertices:
            v.co += delta
        wheel.data.update()
    bpy.ops.object.select_all(action="DESELECT")
    wheel.select_set(True)
    bpy.context.view_layer.objects.active = wheel
    bpy.context.scene.cursor.location = center
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    wheel.name = f"Wheel_{key}"
    wheel.data.name = f"Wheel_{key}_Mesh"
    wheel_centers[key] = center
    print(
        f"Wheel_{key}: center=({center.x:.5f}, {center.y:.5f}, {center.z:.5f}) "
        f"halfTrack={mean_half_track:.5f} radius={center.z:.5f}"
    )

# Join every static body part into one multi-material mesh.
bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
preferred = [
    o for o in body_parts if o.name.startswith("Shvan92_Body_Shvan92_bodymat_0")
]
active_body = preferred[0] if preferred else body_parts[0]
bpy.context.view_layer.objects.active = active_body
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Shvan92_Body"
body.data.name = "Shvan92_Body"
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


root = make_empty("Shvan92_Root")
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
    "Shvan92_Root",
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
        f"  NODE {obj.name:<22} parent={obj.parent.name if obj.parent else '-'} "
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
out_webp = os.path.join(work_dir, "shvan92_webp.glb")
out_quant = os.path.join(work_dir, "shvan92_quant.glb")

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
