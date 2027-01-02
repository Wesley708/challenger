#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/trinity_03.glb` from the CC BY 4.0
"Trinity '03 - Low Poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/trinity-03-low-poly-model-32ac065960334899afc8ff6fbb2d79ee
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/trinity_03_-_low_poly_model.glb
Masked atlas copies: /tmp/opencode/car_pipeline/019_tex/
  - badges_masked_safe.png (Carbadges_misc_U base color = Image_12; material has no
    normal map). SAFE variant: the chrome shield emblem (px [426,839..509,896], strong
    resemblance to the Cadillac crest) was erased (alpha 0) so only the TRINITY letter
    glyphs remain; the front badge (which only sampled the emblem) is therefore empty.
  - plates_masked.png (Numberplates_Misk_U base color = Image_11; rear plate only)
  - bottom_masked.png (UCB_BOTTOM_LT base color = Image_3; recommended, smaller than
    the source JPEG and drops the unused 70.7% of the atlas)

What this script does:
  1. Imports the Sketchfab GLB, bakes world transforms and swaps the badge/plate/bottom
     atlases for the masked copies (only the textures this car actually uses survive).
  2. Splits the shared lamp material `UCB_Lights_and_Glass` per lamp mesh into
     Trinity_Light_Head / _Brake / _Blinker / _Reverse (the transparent lenses on
     `UCB_Lights_and_Glass_Transperent` stay on the glass material).
  3. Isolates the 4 wheels (WheelStock_FL/FR/RL/RR), drops unused secondary UV sets and
     joins every static body part (body, bottom, bumpers, interior, glass, lamps,
     calipers, badges, plate...) into `Trinity_Body` (multi-material mesh).
  4. Rotates -90 deg around Z so the source front (+X) points to Blender -Y (glTF +Z /
     Babylon +Z) and the source left (+Y) to +X (roll/pitch/yaw embedded are 0).
  5. Normalizes to metres: 4.70 m long (source 4.4337 m, scale 1.060052), X/Y centred,
     wheels resting on z=0; wheel pivots on the geometric centre; the 3.4 mm asymmetric
     wheel-set offset is symmetrised (track ±0.7517 m, wheel meshes shifted accordingly).
  6. Creates the hierarchy expected by `extractCarRig`:
       Trinity_Root
         BodyShell -> Trinity_Body
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
         Suspension_RL -> Wheel_RL
         Suspension_RR -> Wheel_RR
  7. Exports a temporary hi-res GLB and optimizes it with gltf-transform
     (webp + quantize + prune) into `public/models/trinity_03.glb`.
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

SRC_GLB = "/home/wesley/Downloads/trinity_03_-_low_poly_model.glb"
MASK_DIR = "/tmp/opencode/car_pipeline/019_tex"
BADGE_ATLAS_MASKED = f"{MASK_DIR}/badges_masked_safe.png"
PLATE_ATLAS_MASKED = f"{MASK_DIR}/plates_masked.png"
BOTTOM_ATLAS_MASKED = f"{MASK_DIR}/bottom_masked.png"
OUT_HIRES = "/tmp/opencode/car_pipeline/019_build/trinity_rig_hires.glb"
OUT_FINAL = "/home/wesley/Documentos/challenger/public/models/trinity_03.glb"
TARGET_LENGTH = 4.70
WEBP_QUALITY = 85

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")
assert len(mesh_objects) == 33, len(mesh_objects)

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
        # Blender suffixes duplicated names (.001) when the same image is shared.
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


# Image_12 = Carbadges_misc_U, Image_11 = Numberplates_Misk_U, Image_3 = UCB_BOTTOM_LT.
swap_images("Carbadges_misc_U", {"Image_12": BADGE_ATLAS_MASKED})
swap_images("Numberplates_Misk_U", {"Image_11": PLATE_ATLAS_MASKED})
swap_images("UCB_BOTTOM_LT", {"Image_3": BOTTOM_ATLAS_MASKED})

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp material per lamp mesh so the runtime can drive
#     headlights, brake lights, indicators and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_PATTERNS = [
    (re.compile(r"Headlights_UCB_Lights_and_Glass", re.I), "Trinity_Light_Head"),
    (re.compile(r"Brakelights_UCB_Lights_and_Glass", re.I), "Trinity_Light_Brake"),
    (re.compile(r"Blinkers_UCB_Lights_and_Glass", re.I), "Trinity_Light_Blinker"),
    (re.compile(r"(?<!lights_)Reverse_UCB_Lights_and_Glass", re.I), "Trinity_Light_Reverse"),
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
assert split_count == 4, split_count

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

# Remove the imported Sketchfab wrapper empties so mesh names never collide.
for obj in list(bpy.context.scene.objects):
    if obj.type == "EMPTY":
        bpy.data.objects.remove(obj, do_unlink=True)

# ---------------------------------------------------------------------------
# 4. Rotate -90 deg around Z:
#    p_blender = Rz(-90 deg) @ p_import
#    front +X -> -Y (glTF +Z), left +Y -> +X, up +Z unchanged.
#    (Embedded roll/pitch/yaw are 0: wheels already sit on z=0.)
# ---------------------------------------------------------------------------
src_xform = Matrix.Rotation(math.radians(-90.0), 4, "Z")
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

# Web lookup anchors (game frame, metres, L=4.70) printed before joining.
def report_bbox(label: str, obj: bpy.types.Object) -> None:
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    # Blender (x, y, z) -> game (x, z, -y)
    print(
        f"BBOX {label}: game x[{mn.x:.4f},{mx.x:.4f}] y[{mn.z:.4f},{mx.z:.4f}] "
        f"z[{-mx.y:.4f},{-mn.y:.4f}] center=({(mn.x+mx.x)*0.5:.4f},{(mn.z+mx.z)*0.5:.4f},{(-(mn.y+mx.y)*0.5):.4f})"
    )

for obj in mesh_objects:
    if any(k in obj.name for k in (
        "Headlights_UCB", "Headlight_Glass", "Brakelights_UCB", "Reverse_UCB",
        "Blinkers_UCB", "Bumper_foglights", "Numberplate_rear", "Badges",
        "body_Trinity", "bottom_UCB",
    )):
        report_bbox(obj.name, obj)

# Wheel pivots at their own geometric centre; symmetrise the 3.4 mm source
# wheel-set offset (FL/RL +0.7108 native vs FR/RR -0.7074) around x = 0.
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
        # Shift the wheel mesh itself so the geometry stays centred on the symmetric track.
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
        f"Wheel_{key}: shift_dx={dx:+.5f} centerGame=({center.x:.5f}, {center.z:.5f}, {-center.y:.5f}) "
        f"halfTrack={mean_half_track:.5f} radius={(mx.z - mn.z) * 0.5:.5f} "
        f"minZ={mn.z:.6f} size=({mx.x - mn.x:.4f},{mx.y - mn.y:.4f},{mx.z - mn.z:.4f})"
    )

# Join every static body part into one multi-material mesh.
bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
preferred = [
    o for o in body_parts if o.name.startswith("Trinity03_body_Trinity_03_bodymat_0")
]
active_body = preferred[0] if preferred else body_parts[0]
bpy.context.view_layer.objects.active = active_body
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Trinity_Body"
body.data.name = "Trinity_Body"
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


root = make_empty("Trinity_Root")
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
    "Trinity_Root",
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
out_webp = os.path.join(work_dir, "trinity_webp.glb")
out_quant = os.path.join(work_dir, "trinity_quant.glb")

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
