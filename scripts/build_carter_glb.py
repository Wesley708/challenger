#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/carter_98.glb` from the CC BY 4.0
"Carter '98 - Low Poly Model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/carter-98-low-poly-model-3af773617c7f481da2ba5d307412ce35
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/carter_98_-_low_poly_model.glb
Masked atlas copies: /tmp/opencode/car_pipeline/016_tex/
  - badges_masked.png  (Carbadges_misc_U base color = Image_12; material has no normal map)
  - plates_masked.png  (Numberplates_Misk_U base color = Image_11)
  - bottom_masked.png  (optional; not used: UCB_BOTTOM_LT atlas has no third-party marks
                        and the JPEG source is lighter than the masked PNG)

What this script does:
  1. Imports the Sketchfab GLB, bakes world transforms (wheels/calipers carry non-uniform
     node scales; Suspension and badges too) and swaps the badge/plate atlases for the
     masked copies (only the emblems/plate this car actually uses survive).
  2. Splits the shared lamp material `UCB_Lights_and_Glass` per lamp mesh into
     Carter_Light_Head (headlights + bumper foglights) / _Brake / _Blinker / _Reverse.
     Renames the authored black paint material to `Carter98_Bodymat` (Daniel-batch paint).
  3. Isolates the 4 wheels (WhellStock_FL/FR/RL/RR) and the 4 separate calipers
     (CaliperStock_*), joins every static body part into `Carter_Body` (multi-material
     mesh) and removes unused secondary UV sets.
  4. Rotates -90 deg around Z so the source front (+X) points to Blender -Y (glTF +Z /
     Babylon +Z) and the source left (+Y) to +X (embedded roll/pitch/yaw are 0).
  5. Keeps the native metric scale (L = 5.02280 m, scale 1.000), X/Z centred, wheels
     resting on z=0; wheel pivots on the geometric centre, track symmetrised.
  6. Creates the hierarchy expected by `extractCarRig`:
       Carter_Root
         BodyShell -> Carter_Body
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL + Caliper_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR + Caliper_FR
         Suspension_RL -> Wheel_RL, Caliper_RL
         Suspension_RR -> Wheel_RR, Caliper_RR
  7. Exports a temporary hi-res GLB, strips clearcoat/specular material extensions, and
     optimizes it with gltf-transform (webp + quantize + prune) into
     `public/models/carter_98.glb`.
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

SRC_GLB = "/home/wesley/Downloads/carter_98_-_low_poly_model.glb"
MASK_DIR = "/tmp/opencode/car_pipeline/016_tex"
BADGE_ATLAS_MASKED = f"{MASK_DIR}/badges_masked.png"
PLATE_ATLAS_MASKED = f"{MASK_DIR}/plates_masked.png"
OUT_HIRES = "/tmp/opencode/car_pipeline/016_build/carter_rig_hires.glb"
OUT_FINAL = "/home/wesley/Documentos/challenger/public/models/carter_98.glb"
# Native source length is 5.02280 m: keep metric scale 1.000 (016_geom recommendation).
TARGET_LENGTH = 5.02280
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


# Image_12 = Carbadges_misc_U, Image_11 = Numberplates_Misk_U.
swap_images("Carbadges_misc_U", {"Image_12": BADGE_ATLAS_MASKED})
swap_images("Numberplates_Misk_U", {"Image_11": PLATE_ATLAS_MASKED})

# Authored paint material -> Daniel-batch convention (`*_Bodymat`).
body_paint_mat = bpy.data.materials.get("Carter98_Body")
if body_paint_mat is not None:
    body_paint_mat.name = "Carter98_Bodymat"
    print("Renamed paint material Carter98_Body -> Carter98_Bodymat")

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp material per lamp mesh so the runtime can drive
#     headlights, brake lights, indicators and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_PATTERNS = [
    (re.compile(r"Headlights_UCB_Lights_and_Glass", re.I), "Carter_Light_Head"),
    (re.compile(r"Bumper_Foglights_UCB_Lights_and_Glass", re.I), "Carter_Light_Head"),
    (re.compile(r"Brakelights_UCB_Lights_and_Glass", re.I), "Carter_Light_Brake"),
    (re.compile(r"Blinkers_UCB_Lights_and_Glass", re.I), "Carter_Light_Blinker"),
    (re.compile(r"Reverse_UCB_Lights_and_Glass", re.I), "Carter_Light_Reverse"),
]
split_count = 0
for obj in mesh_objects:
    for i, slot in enumerate(obj.material_slots):
        m = slot.material
        if not m or m.name != "UCB_Lights_and_Glass":
            continue
        for pat, newname in LAMP_PATTERNS:
            if pat.search(obj.name):
                dup = bpy.data.materials.get(newname)
                if dup is None:
                    dup = m.copy()
                    dup.name = newname
                obj.data.materials[i] = dup
                split_count += 1
                print(f"Split lamp material: {obj.name} -> {newname}")
                break
print(f"Split {split_count} lamp material slots")
light_mats = {
    s.material.name
    for o in mesh_objects
    for s in o.material_slots
    if s.material and s.material.name.startswith("Carter_Light_")
}
assert split_count == 6, split_count
assert light_mats == {
    "Carter_Light_Head",
    "Carter_Light_Brake",
    "Carter_Light_Blinker",
    "Carter_Light_Reverse",
}, light_mats

# ---------------------------------------------------------------------------
# 3. Isolate wheels + calipers, bake world transforms
# ---------------------------------------------------------------------------
wheel_sources: dict[str, bpy.types.Object] = {}
caliper_sources: dict[str, bpy.types.Object] = {}
body_parts: list[bpy.types.Object] = []
for obj in mesh_objects:
    m = re.search(r"WhellStock_(FL|FR|RL|RR)", obj.name)
    if m:
        wheel_sources[m.group(1)] = obj
        continue
    m = re.search(r"CaliperStock_(FL|FR|RL|RR)", obj.name)
    if m:
        caliper_sources[m.group(1)] = obj
        continue
    body_parts.append(obj)

assert set(wheel_sources.keys()) == {"FL", "FR", "RL", "RR"}, wheel_sources.keys()
assert set(caliper_sources.keys()) == {"FL", "FR", "RL", "RR"}, caliper_sources.keys()
print("Wheels:", {k: v.name for k, v in wheel_sources.items()})
print("Calipers:", {k: v.name for k, v in caliper_sources.items()})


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
# 4. Rotate -90 deg around Z:
#    p_blender = Rz(-90 deg) @ p_import
#    front +X -> -Y (glTF +Z), left +Y -> +X, up +Z unchanged.
#    (Embedded roll/pitch/yaw are 0: nothing to level.)
# ---------------------------------------------------------------------------
src_xform = Matrix.Rotation(math.radians(-90.0), 4, "Z")
for obj in mesh_objects:
    obj.matrix_world = src_xform
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 5. Normalize to metres: TARGET_LENGTH long (native scale), X/Y centred, lowest point on z=0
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

# Wheel pivots at their own geometric centre (the mesh origin in the source sits
# 123.7 mm outboard on the outer tyre face); symmetrise track around x = 0.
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
        f"Wheel_{key}: shift_dx={dx:+.5f} center=({center.x:.5f}, {center.y:.5f}, {center.z:.5f}) "
        f"halfTrack={mean_half_track:.5f} radius={(mx.z - mn.z) * 0.5:.5f} "
        f"minZ={mn.z:.6f} size=({mx.x - mn.x:.4f},{mx.y - mn.y:.4f},{mx.z - mn.z:.4f})"
    )

# Give each caliper a clean name / mesh name (kept as separate rigid part on the knuckle/axle).
for key, caliper in caliper_sources.items():
    caliper.name = f"Caliper_{key}"
    caliper.data.name = f"Caliper_{key}_Mesh"

# Join every static body part into one multi-material mesh.
bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
preferred = [
    o for o in body_parts if o.name.startswith("Carter98_Body_Carter98_Body_0")
]
active_body = preferred[0] if preferred else body_parts[0]
bpy.context.view_layer.objects.active = active_body
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Carter_Body"
body.data.name = "Carter_Body"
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


root = make_empty("Carter_Root")
body_shell = make_empty("BodyShell")
attach(body_shell, root)
attach(body, body_shell)

for key, wheel in wheel_sources.items():
    wc = wheel_centers[key].copy()
    susp = make_empty(f"Suspension_{key}", wc)
    attach(susp, root)
    caliper = caliper_sources[key]
    if key.startswith("F"):
        knuckle = make_empty(f"SteerKnuckle_{key}", wc)
        attach(knuckle, susp)
        attach(wheel, knuckle)
        attach(caliper, knuckle)
    else:
        attach(wheel, susp)
        attach(caliper, susp)

KEEP_EMPTIES = {
    "Carter_Root",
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
# 7b. Strip clearcoat / specular material extensions from the hi-res GLB
#     (game runtime applies its own PBR clearcoat response; audit item 5 asks
#     for simplified standard PBR extensions).
# ---------------------------------------------------------------------------
def strip_material_extensions(path: str) -> None:
    with open(path, "rb") as f:
        data = f.read()
    magic, version, total = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2
    off = 12
    chunks = []
    while off < total:
        clen, ctype = struct.unpack_from("<I4s", data, off)
        chunks.append((ctype, data[off + 8 : off + 8 + clen]))
        off += 8 + clen
    assert chunks and chunks[0][0] == b"JSON"
    doc = json.loads(chunks[0][1].decode("utf-8"))
    drop = {"KHR_materials_clearcoat", "KHR_materials_specular"}
    for mat in doc.get("materials", []):
        ex = mat.get("extensions")
        if isinstance(ex, dict):
            for k in drop:
                ex.pop(k, None)
            if not ex:
                mat.pop("extensions", None)
    for key in ("extensionsUsed", "extensionsRequired"):
        if key in doc and isinstance(doc[key], list):
            doc[key] = [e for e in doc[key] if e not in drop]
            if not doc[key]:
                doc.pop(key, None)
    new_json = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    pad = (4 - len(new_json) % 4) % 4
    new_json += b" " * pad
    out_chunks = [(b"JSON", new_json)] + chunks[1:]
    payload = b""
    for ctype, cdata in out_chunks:
        cpad = (4 - len(cdata) % 4) % 4
        cdata = cdata + (b"\x00" * cpad if cpad else b"")
        payload += struct.pack("<I4s", len(cdata), ctype) + cdata
    header = struct.pack("<4sII", b"glTF", 2, 12 + len(payload))
    with open(path, "wb") as f:
        f.write(header + payload)
    print(
        "Stripped material extensions; extensionsUsed now:",
        doc.get("extensionsUsed", []),
    )


strip_material_extensions(OUT_HIRES)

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
out_webp = os.path.join(work_dir, "carter_webp.glb")
out_quant = os.path.join(work_dir, "carter_quant.glb")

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
