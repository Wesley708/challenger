#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/fairheaven_lt_80.glb` from the CC BY 4.0
"Fairheaven LT '80 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/fairheaven-lt-80-low-poly-model-e2678da920cc4be68dbc193727919ffb
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/fairheaven_lt_80_-_low_poly_model.glb
Masked atlas copies: /tmp/opencode/car_pipeline/018_tex/
  - badges_masked.png   (Carbadges_misc_U base color = Image_10; material has no normal map)
  - plates_masked.png   (Numberplates_Misk_U base color = Image_9)
  - bottom_masked.png   (shared base color Image_2 of UCB_BOTTOM_GT + UCB_Interior_Trim)

What this script does:
  1. Imports the Sketchfab GLB, swaps the masked atlases (same size / UVs).
  2. Splits the shared lamp material `UCB_Lights_and_Glass` per lamp mesh into
     FairheavenLT_Light_Head / _Brake / _Reverse, and splits the amber front indicator
     band out of the translucent `Headlights_Glass` mesh into FairheavenLT_Light_Blinker
     (there is no dedicated Blinkers mesh and no rear turn signal in the source).
  3. Isolates the 4 wheels (source labels RL/RR are swapped physically: RL sits on the
     right / -X, RR on the left / +X -> mapped by physical position), bakes world
     transforms and drops unused secondary UV layers.
  4. Levels the embedded roll (+0.0386 deg, measured from the wheel centres) and applies
     the import -> game transform (source front +X, left +Y, up +Z):
        p_blender = Rz(-90 deg) @ Rx(-roll) @ p_import
     so source front maps to glTF +Z, source left to glTF +X, up to glTF +Y.
  5. Normalizes to metres: keeps native 5.00125 m length (scale ~1.000), X/Z centred on
     the bbox, tyres resting on z=0; wheel pivots on the geometric centre, track
     symmetrised (~3.1 mm source skew).
  6. Joins every static body part into `FairheavenLT_Body` (multi-material mesh) and
     builds the hierarchy expected by `extractCarRig`:
        FairheavenLT_Root
          BodyShell -> FairheavenLT_Body
          Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
          Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
          Suspension_RL -> Wheel_RL
          Suspension_RR -> Wheel_RR
  7. Exports a temporary hi-res GLB and optimizes it with gltf-transform
     (webp + quantize unless COLOR_0 + prune) into `public/models/fairheaven_lt_80.glb`;
     plates/badges materials are switched to alphaMode MASK (cutoff 0.45).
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

import bmesh
import bpy
from mathutils import Matrix, Vector

SRC_GLB = "/home/wesley/Downloads/fairheaven_lt_80_-_low_poly_model.glb"
MASK_DIR = "/tmp/opencode/car_pipeline/018_tex"
BADGE_ATLAS_MASKED = f"{MASK_DIR}/badges_masked.png"
PLATE_ATLAS_MASKED = f"{MASK_DIR}/plates_masked.png"
BOTTOM_ATLAS_MASKED = f"{MASK_DIR}/bottom_masked.png"
OUT_HIRES = "/tmp/opencode/car_pipeline/018_build/fairheavenlt_rig_hires.glb"
OUT_FINAL = "/home/wesley/Documentos/challenger/public/models/fairheaven_lt_80.glb"
TARGET_LENGTH = 5.00125  # source native 5.00125 m -> scale ~1.0 (018_geom report §2)
WEBP_QUALITY = 85

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")
assert len(mesh_objects) == 32, len(mesh_objects)

# ---------------------------------------------------------------------------
# 2. Swap texture atlases for sanitized masks (same dimensions / UVs)
# ---------------------------------------------------------------------------
_IMG_CACHE: dict[str, bpy.types.Image] = {}


def load_mask(path: str) -> bpy.types.Image:
    if not os.path.exists(path):
        raise FileNotFoundError(f"masked atlas not found: {path}")
    if path not in _IMG_CACHE:
        img = bpy.data.images.load(path, check_existing=False)
        img.colorspace_settings.name = "sRGB"
        _IMG_CACHE[path] = img
    return _IMG_CACHE[path]


def swap_images(mat_name: str, mapping: dict[str, str]) -> None:
    mat = bpy.data.materials.get(mat_name)
    if mat is None:
        raise RuntimeError(f"material not found: {mat_name}")
    tex_nodes = [n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
    print(f"Material {mat_name} texture nodes:", [(n.name, n.image.name) for n in tex_nodes])
    seen: set[str] = set()
    for n in tex_nodes:
        src = n.image.name
        base = src.split(".")[0]
        if base in mapping:
            path = mapping[base]
            n.image = load_mask(path)
            seen.add(src)
            print(f"Mask swap: {mat_name}: {src} -> {path}")
    if not seen:
        raise RuntimeError(
            f"no image node replaced in {mat_name}: nodes had "
            f"{[n.image.name for n in tex_nodes if n.image]}"
        )


swap_images("Carbadges_misc_U", {"Image_10": BADGE_ATLAS_MASKED})
swap_images("Numberplates_Misk_U", {"Image_9": PLATE_ATLAS_MASKED})
# Image_2 is shared by UCB_BOTTOM_GT and UCB_Interior_Trim; bottom_masked.png is the
# union of both materials' UVs, so swap it in both (cached -> single datablock).
for shared_mat in ("UCB_BOTTOM_GT", "UCB_Interior_Trim"):
    swap_images(shared_mat, {"Image_2": BOTTOM_ATLAS_MASKED})

# ---------------------------------------------------------------------------
# 2b. Split the shared opaque lamp material per lamp mesh so the runtime can
#     drive headlights, brake lights and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_MAT_PATTERNS = [
    (re.compile(r"Headlights_UCB_Lights_and_Glass", re.I), "FairheavenLT_Light_Head"),
    (re.compile(r"Brakelights_UCB_Lights_and_Glass", re.I), "FairheavenLT_Light_Brake"),
    (re.compile(r"Reverse_UCB_Lights_and_Glass", re.I), "FairheavenLT_Light_Reverse"),
]
split_count = 0
for obj in mesh_objects:
    for i, slot in enumerate(obj.material_slots):
        m = slot.material
        if not m or m.name != "UCB_Lights_and_Glass":
            continue
        for pat, newname in LAMP_MAT_PATTERNS:
            if pat.search(obj.name):
                dup = m.copy()
                dup.name = newname
                obj.data.materials[i] = dup
                split_count += 1
                print(f"Split lamp material: {obj.name} -> {newname}")
                break
print(f"Split {split_count} lamp material slots")
assert split_count == 3, split_count

# ---------------------------------------------------------------------------
# 3. Isolate wheels (remapping the swapped RL/RR labels physically), bake worlds
# ---------------------------------------------------------------------------
# Source mesh labels: RL sits on the RIGHT (-X), RR on the LEFT (+X).
WHEEL_LABEL_TO_PHYSICAL = {"FL": "FL", "FR": "FR", "RL": "RR", "RR": "RL"}
wheel_sources: dict[str, bpy.types.Object] = {}
body_parts: list[bpy.types.Object] = []
for obj in mesh_objects:
    m = re.search(r"WheelHubcaps_(FL|FR|RL|RR)_RB1c", obj.name)
    if m:
        physical = WHEEL_LABEL_TO_PHYSICAL[m.group(1)]
        assert physical not in wheel_sources, physical
        wheel_sources[physical] = obj
    else:
        body_parts.append(obj)

assert set(wheel_sources.keys()) == {"FL", "FR", "RL", "RR"}, wheel_sources.keys()
print("Wheels (physical key -> source object):", {k: v.name for k, v in wheel_sources.items()})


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
# 3a. Measure + level the embedded roll (+0.0386 deg, left side ~0.985 mm high)
# ---------------------------------------------------------------------------
def world_bbox(obj: bpy.types.Object):
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


w_pre = {}
for key, wheel in wheel_sources.items():
    mn, mx = world_bbox(wheel)
    w_pre[key] = (mn + mx) * 0.5
left_z = 0.5 * (w_pre["FL"].z + w_pre["RL"].z)
right_z = 0.5 * (w_pre["FR"].z + w_pre["RR"].z)
half_track_pre = 0.5 * ((w_pre["FL"].y - w_pre["FR"].y) + (w_pre["RL"].y - w_pre["RR"].y)) * 0.5
roll = math.atan2(left_z - right_z, 2.0 * half_track_pre)
print(
    f"Embedded roll = {math.degrees(roll):+.5f} deg "
    f"(left z={left_z:.6f}, right z={right_z:.6f}, halfTrack={half_track_pre:.5f})"
)
assert abs(math.degrees(roll)) < 0.2, roll

# Source front +X, left +Y, up +Z (import frame). Level roll about X, then permute to
# game glTF frame: glTF x = left = Blender +Y_new, glTF z = front = Blender -Y_new.
src_xform = Matrix.Rotation(math.radians(-90.0), 4, "Z") @ Matrix.Rotation(-roll, 4, "X")
for obj in [*body_parts, *wheel_sources.values()]:
    obj.matrix_world = src_xform @ obj.matrix_world
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 3b. Split the amber front indicator band (low z band ~0.571-0.618 in the
#     import frame, i.e. height above ground) out of Headlights_Glass.
# ---------------------------------------------------------------------------
hl_glass = next(
    (o for o in body_parts if o.name.startswith("Fairheaven_LT80_Headlights_Glass")),
    None,
)
assert hl_glass is not None, "Headlights_Glass mesh not found"
BLINKER_MAX_Z = 0.624  # amber band <=0.618, headlight covers >=0.630
assert hl_glass.material_slots and hl_glass.material_slots[0].material.name == "UCB_Lights_and_Glass_Transperent"
blinker_mat = hl_glass.material_slots[0].material.copy()
blinker_mat.name = "FairheavenLT_Light_Blinker"

blinker_obj = hl_glass.copy()
blinker_obj.data = hl_glass.data.copy()
blinker_obj.name = "FairheavenLT_Blinker_Front"
blinker_obj.data.name = "FairheavenLT_Blinker_Front"
bpy.context.collection.objects.link(blinker_obj)
blinker_obj.data.materials[0] = blinker_mat

for target, keep_low in ((blinker_obj, True), (hl_glass, False)):
    bm = bmesh.new()
    bm.from_mesh(target.data)
    if keep_low:
        doomed = [f for f in bm.faces if f.calc_center_median().z >= BLINKER_MAX_Z]
    else:
        doomed = [f for f in bm.faces if f.calc_center_median().z < BLINKER_MAX_Z]
    bmesh.ops.delete(bm, geom=doomed, context="FACES")
    bm.to_mesh(target.data)
    bm.free()
    target.data.update()
    target.data.calc_loop_triangles()
print(
    f"Blinker split: blinker={len(blinker_obj.data.loop_triangles)} tris, "
    f"headlight glass={len(hl_glass.data.loop_triangles)} tris"
)
assert len(blinker_obj.data.loop_triangles) > 0 and len(hl_glass.data.loop_triangles) > 0
body_parts.append(blinker_obj)

# ---------------------------------------------------------------------------
# 4. Normalize to metres: native 5.00125 m long (scale ~1.0), X/Y centred on the
#    bbox, lowest point on z=0.
# ---------------------------------------------------------------------------
all_pts = [
    v.co.copy()
    for o in [*body_parts, *wheel_sources.values()]
    for v in o.data.vertices
]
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
for obj in [*body_parts, *wheel_sources.values()]:
    obj.matrix_world = norm_xform @ obj.matrix_world
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# Wheel pivots at their own geometric centre; symmetrise the ~3.1 mm source
# wheel-set offset around the body axis x=0.
wheel_centers: dict[str, Vector] = {}
for key, wheel in wheel_sources.items():
    mn, mx = world_bbox(wheel)
    wheel_centers[key] = (mn + mx) * 0.5
print("Wheel centers pre-symmetrise:", {k: tuple(round(v, 5) for v in c) for k, c in wheel_centers.items()})
assert wheel_centers["FL"].x > 0 and wheel_centers["FR"].x < 0
assert wheel_centers["RL"].x > 0 and wheel_centers["RR"].x < 0
assert wheel_centers["FL"].y < 0 and wheel_centers["RL"].y > 0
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
        wheel.data.update()
    mn, mx = world_bbox(wheel)
    bpy.ops.object.select_all(action="DESELECT")
    wheel.select_set(True)
    bpy.context.view_layer.objects.active = wheel
    bpy.context.scene.cursor.location = center
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    wheel.name = f"Wheel_{key}"
    wheel.data.name = f"Wheel_{key}_Mesh"
    wheel_centers[key] = center
    print(
        f"Wheel_{key}: dx={dx:+.6f} center=({center.x:.5f}, {center.y:.5f}, {center.z:.5f}) "
        f"halfTrack={mean_half_track:.5f} radius={(mx.z - mn.z) * 0.5:.5f} "
        f"halfW={(mx.x - mn.x) * 0.5:.5f} size=({mx.x - mn.x:.4f},{mx.y - mn.y:.4f},{mx.z - mn.z:.4f}) "
        f"minZ={mn.z:.6f}"
    )

# Join every static body part (shell, glass, lights, wheels excluded) into one mesh.
bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
preferred = [
    o for o in body_parts if o.name.startswith("Fairheaven_LT80_body_Fairheaven_LT80_Bodymat_0")
]
active_body = preferred[0] if preferred else body_parts[0]
bpy.context.view_layer.objects.active = active_body
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "FairheavenLT_Body"
body.data.name = "FairheavenLT_Body"
body.location = (0.0, 0.0, 0.0)

bpy.context.view_layer.update()
body_pts = [body.matrix_world @ v.co for v in body.data.vertices]
print(
    "Body bbox metres (Blender): x", round(min(p.x for p in body_pts), 4), round(max(p.x for p in body_pts), 4),
    "y", round(min(p.y for p in body_pts), 4), round(max(p.y for p in body_pts), 4),
    "z", round(min(p.z for p in body_pts), 4), round(max(p.z for p in body_pts), 4),
)
body.data.calc_loop_triangles()
print(f"Body: {len(body.data.loop_triangles)} tris, {len(body.data.polygons)} polys, {len(body.material_slots)} material slots")
print("Body material slots:", [s.material.name for s in body.material_slots])
for slot in body.material_slots:
    m = slot.material
    if m and m.name in ("Numberplates_Misk_U", "Carbadges_misc_U"):
        # Mark alpha-hashed in Blender; the exported GLB JSON is patched to MASK after prune.
        try:
            m.blend_method = "CLIP"
            m.alpha_threshold = 0.45
        except Exception as exc:  # pragma: no cover
            print("blend_method not set:", exc)
has_color = any(len(o.data.color_attributes) > 0 for o in [body, *wheel_sources.values()])
print("Mesh has COLOR_0/color attributes:", has_color)

# ---------------------------------------------------------------------------
# 5. Build the game rig hierarchy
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


root = make_empty("FairheavenLT_Root")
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
    "FairheavenLT_Root",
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
        f"  NODE {obj.name:<24} parent={obj.parent.name if obj.parent else '-'} "
        f"loc={tuple(round(v, 4) for v in obj.location)} type={obj.type}"
    )

# ---------------------------------------------------------------------------
# 6. Export temporary hi-res GLB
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
# 7. Optimize with gltf-transform: webp + quantize (unless COLOR_0) + prune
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


def patch_glb_json(path: str, mutate) -> None:
    with open(path, "rb") as f:
        data = f.read()
    magic, version, total = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67 and version == 2
    json_len, json_type = struct.unpack_from("<II", data, 12)
    assert json_type == 0x4E4F534A
    doc = json.loads(data[20 : 20 + json_len].decode("utf-8"))
    rest = data[20 + json_len :]
    mutate(doc)
    blob = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    blob += b" " * ((4 - len(blob) % 4) % 4)
    out = struct.pack("<III", magic, version, 12 + 8 + len(blob) + len(rest))
    out += struct.pack("<II", len(blob), 0x4E4F534A) + blob + rest
    with open(path, "wb") as f:
        f.write(out)


gt = find_gltf_transform()
work_dir = os.path.dirname(OUT_HIRES)
out_webp = os.path.join(work_dir, "fairheavenlt_webp.glb")
out_quant = os.path.join(work_dir, "fairheavenlt_quant.glb")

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


def _mask_alpha(doc: dict) -> None:
    for mat in doc.get("materials", []):
        if mat.get("name") in ("Numberplates_Misk_U", "Carbadges_misc_U"):
            mat["alphaMode"] = "MASK"
            mat["alphaCutoff"] = 0.45
            mat["doubleSided"] = True
            print("alphaMode MASK:", mat.get("name"))


patch_glb_json(OUT_FINAL, _mask_alpha)
print("Exported final:", OUT_FINAL, os.path.getsize(OUT_FINAL))
