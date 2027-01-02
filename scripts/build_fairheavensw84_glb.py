#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/fairheaven_sw_84.glb` from the CC BY 4.0
"Fairheaven SW '84 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/fairheaven-sw-84-low-poly-model-aa0becb6e854422596cac6b21bf79787
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/fairheaven_sw_84_-_low_poly_model.glb
Masked atlas copies: /tmp/opencode/car_pipeline/020_tex/
  - badges_masked.png   (Carbadges_misc_U base color = Image_11; material has no normal map)
  - plates_masked.png   (Numberplates_Misk_U base color = Image_7)
  - bottom_masked.png   (shared base color Image_0 of UCB_BOTTOM_GT + UCB_Interior_Trim)

Transform recipe (020_geom/report.md §0.1, import Blender frame X=front, Y=left, Z=up):
  x_g = (Y - 23999423) * cos(roll) + Z * sin(roll)     (left +, rolled +0.0360537 deg)
  y_g = -(Y - 23999423) * sin(roll) + Z * cos(roll) - 0.015095
  z_g = X + 0.023903                                   (front +)
  Blender output = (x_g, -z_g, y_g) -> export_yup gives glTF (x_g, y_g, z_g).

Hierarchy:
  FairheavenSW84_Root
    BodyShell -> FairheavenSW84_Body
    Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
    Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
    Suspension_RL -> Wheel_RL
    Suspension_RR -> Wheel_RR
"""

from __future__ import annotations

import bmesh
import bpy
import glob
import json
import math
import os
import re
import shutil
import struct
import subprocess
from mathutils import Matrix, Vector

SRC_GLB = "/home/wesley/Downloads/fairheaven_sw_84_-_low_poly_model.glb"
MASK_DIR = "/tmp/opencode/car_pipeline/020_tex"
BADGE_ATLAS_MASKED = f"{MASK_DIR}/badges_masked.png"
PLATE_ATLAS_MASKED = f"{MASK_DIR}/plates_masked.png"
BOTTOM_ATLAS_MASKED = f"{MASK_DIR}/bottom_masked.png"
OUT_HIRES = "/tmp/opencode/car_pipeline/020_build/fairheavensw84_rig_hires.glb"
OUT_FINAL = "/home/wesley/Documentos/challenger/public/models/fairheaven_sw_84.glb"
WEBP_QUALITY = 85

SRC_OFFSET_Y = 23.999423
SRC_OFFSET_X = 0.023903
ROLL_DEG = 0.0360537
FLOOR_SHIFT = -0.015095

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)
mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")
assert len(mesh_objects) == 35, len(mesh_objects)

# ---------------------------------------------------------------------------
# 2. Swap masked atlases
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
            n.image = load_mask(mapping[base])
            seen.add(src)
            print(f"Mask swap: {mat_name}: {src} -> {mapping[base]}")
    if not seen:
        raise RuntimeError(
            f"no image node replaced in {mat_name}: nodes had "
            f"{[n.image.name for n in tex_nodes if n.image]}"
        )


swap_images("Carbadges_misc_U", {"Image_11": BADGE_ATLAS_MASKED})
swap_images("Numberplates_Misk_U", {"Image_7": PLATE_ATLAS_MASKED})
for shared_mat in ("UCB_BOTTOM_GT", "UCB_Interior_Trim"):
    swap_images(shared_mat, {"Image_0": BOTTOM_ATLAS_MASKED})

# ---------------------------------------------------------------------------
# 2b. Split shared opaque lamp material per lamp mesh
# ---------------------------------------------------------------------------
LAMP_PATTERNS = [
    (re.compile(r"Headlights001.*UCB_Lights_and_Glass", re.I), "FairheavenSW84_Light_Head"),
    (re.compile(r"Brakelights006.*UCB_Lights_and_Glass", re.I), "FairheavenSW84_Light_Brake"),
    (re.compile(r"Reverse006.*UCB_Lights_and_Glass", re.I), "FairheavenSW84_Light_Reverse"),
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
assert split_count == 3, split_count

# ---------------------------------------------------------------------------
# 3. Isolate wheels + bake world transforms
# ---------------------------------------------------------------------------
wheel_sources: dict[str, bpy.types.Object] = {}
body_parts: list[bpy.types.Object] = []
for obj in mesh_objects:
    m = re.search(r"WheelStock_(FL|FR|RL|RR)002", obj.name)
    if m:
        key = m.group(1)
        assert key not in wheel_sources, key
        wheel_sources[key] = obj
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
for obj in mesh_objects:
    while len(obj.data.uv_layers) > 1:
        obj.data.uv_layers.remove(obj.data.uv_layers[-1])

# ---------------------------------------------------------------------------
# 4. Import -> game frame (report §0.1)
# ---------------------------------------------------------------------------
roll = math.radians(ROLL_DEG)
c, s = math.cos(roll), math.sin(roll)
GAME_XFORM = Matrix(
    (
        (0.0, c, s, -c * SRC_OFFSET_Y),
        (-1.0, 0.0, 0.0, -SRC_OFFSET_X),
        (0.0, -s, c, s * SRC_OFFSET_Y + FLOOR_SHIFT),
        (0.0, 0.0, 0.0, 1.0),
    )
)
for obj in [*body_parts, *wheel_sources.values()]:
    obj.matrix_world = GAME_XFORM
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 5. Recenter bbox X/Y, floor at Z=0, scale 1.0 (native 5.0278 m)
# ---------------------------------------------------------------------------
all_pts = [v.co.copy() for o in [*body_parts, *wheel_sources.values()] for v in o.data.vertices]
mn_all = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
mx_all = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
print(
    f"Pre-center bbox Blender x[{mn_all.x:.6f},{mx_all.x:.6f}] y[{mn_all.y:.6f},{mx_all.y:.6f}] "
    f"z[{mn_all.z:.6f},{mx_all.z:.6f}] len={(mx_all.y - mn_all.y):.6f} width={(mx_all.x - mn_all.x):.6f} "
    f"height={(mx_all.z - mn_all.z):.6f}"
)
shift = Vector(((mn_all.x + mx_all.x) * 0.5, (mn_all.y + mx_all.y) * 0.5, mn_all.z))
recenter = Matrix.Translation(-shift)
for obj in [*body_parts, *wheel_sources.values()]:
    obj.matrix_world = recenter
    apply_world(obj, location=True)
bpy.context.view_layer.update()

# Wheel pivots at geometric centre; symmetrise residual track skew (~1.4 mm).
wheel_centers: dict[str, Vector] = {}
for key, wheel in wheel_sources.items():
    pts = [v.co.copy() for v in wheel.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    wheel_centers[key] = (mn + mx) * 0.5
print("Wheel centers pre-symmetrise:", {k: tuple(round(v, 5) for v in c_) for k, c_ in wheel_centers.items()})
assert wheel_centers["FL"].x > 0 and wheel_centers["FR"].x < 0
assert wheel_centers["RL"].x > 0 and wheel_centers["RR"].x < 0
assert wheel_centers["FL"].y < 0 and wheel_centers["RL"].y > 0
mean_half_track = sum(abs(c_.x) for c_ in wheel_centers.values()) / 4.0
for key, wheel in wheel_sources.items():
    center = wheel_centers[key].copy()
    target_x = mean_half_track if key.endswith("L") else -mean_half_track
    dx = target_x - center.x
    if abs(dx) > 1e-9:
        for v in wheel.data.vertices:
            v.co.x += dx
        center.x = target_x
        wheel.data.update()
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
    wheel_centers[key] = center
    print(
        f"Wheel_{key}: dx={dx:+.6f} center=({center.x:.5f}, {center.y:.5f}, {center.z:.5f}) "
        f"halfTrack={mean_half_track:.5f} radius={(mx.z - mn.z) * 0.5:.5f} "
        f"size=({mx.x - mn.x:.4f},{mx.y - mn.y:.4f},{mx.z - mn.z:.4f}) minZ={mn.z:.6f}"
    )

# ---------------------------------------------------------------------------
# 3b. Split the amber rear indicator lenses out of Taillights_Glass006 into a
#     dedicated FairheavenSW84_Light_Blinker material/mesh.
# ---------------------------------------------------------------------------
tail_glass = next(
    (o for o in body_parts if o.name.startswith("Fairheaven_LT80_Taillights_Glass006")),
    None,
)
assert tail_glass is not None, "Taillights_Glass mesh not found"
assert tail_glass.material_slots and "Transp" in tail_glass.material_slots[0].material.name
blinker_mat = tail_glass.material_slots[0].material.copy()
blinker_mat.name = "FairheavenSW84_Light_Blinker"

blinker_obj = tail_glass.copy()
blinker_obj.data = tail_glass.data.copy()
blinker_obj.name = "FairheavenSW84_Blinker_Rear"
blinker_obj.data.name = "FairheavenSW84_Blinker_Rear"
bpy.context.collection.objects.link(blinker_obj)
blinker_obj.data.materials[0] = blinker_mat


def face_islands(me):
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    seen = set()
    islands = []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack = [f]
        comp = []
        seen.add(f.index)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf.index not in seen:
                        seen.add(nf.index)
                        stack.append(nf)
        islands.append(comp)
    bm.free()
    return islands


# Height bands (final Blender frame, Z = up): brake lenses ~0.709, amber ~0.646, reverse caps ~0.584.
AMBER_MIN_Z, AMBER_MAX_Z = 0.622, 0.678
for target, keep_amber in ((blinker_obj, True), (tail_glass, False)):
    me = target.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    seen = set()
    doomed_faces = []
    for f0 in bm.faces:
        if f0.index in seen:
            continue
        stack = [f0]
        seen.add(f0.index)
        comp = []
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf.index not in seen:
                        seen.add(nf.index)
                        stack.append(nf)
        mean_z = sum(fc.calc_center_median().z for fc in comp) / len(comp)
        is_amber = AMBER_MIN_Z <= mean_z <= AMBER_MAX_Z
        tris = sum(len(fc.verts) - 2 for fc in comp)
        print(f"Taillights island tris={tris} meanZ={mean_z:.4f} amber={is_amber}")
        if is_amber != keep_amber:
            doomed_faces.extend(comp)
    bmesh.ops.delete(bm, geom=doomed_faces, context="FACES")
    bm.to_mesh(me)
    bm.free()
    me.update()
    me.calc_loop_triangles()
print(
    f"Blinker split: blinker={len(blinker_obj.data.loop_triangles)} tris, "
    f"remaining tail glass={len(tail_glass.data.loop_triangles)} tris"
)
assert len(blinker_obj.data.loop_triangles) > 0 and len(tail_glass.data.loop_triangles) > 0
body_parts.append(blinker_obj)

# ---------------------------------------------------------------------------
# 6. Join static body parts
# ---------------------------------------------------------------------------
bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
preferred = [o for o in body_parts if o.name.startswith("Fairheaven_SW80_body001")]
active_body = preferred[0] if preferred else body_parts[0]
bpy.context.view_layer.objects.active = active_body
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "FairheavenSW84_Body"
body.data.name = "FairheavenSW84_Body"
body.location = (0.0, 0.0, 0.0)

body_pts = [body.matrix_world @ v.co for v in body.data.vertices]
print(
    "Body bbox Blender: x", round(min(p.x for p in body_pts), 4), round(max(p.x for p in body_pts), 4),
    "y", round(min(p.y for p in body_pts), 4), round(max(p.y for p in body_pts), 4),
    "z", round(min(p.z for p in body_pts), 4), round(max(p.z for p in body_pts), 4),
)
body.data.calc_loop_triangles()
print(f"Body: {len(body.data.loop_triangles)} tris, {len(body.data.polygons)} polys, {len(body.material_slots)} material slots")
print("Body material slots:", [s.material.name for s in body.material_slots])
has_color = any(len(o.data.color_attributes) > 0 for o in [body, *wheel_sources.values()])
print("Mesh has COLOR_0/color attributes:", has_color)

# ---------------------------------------------------------------------------
# 7. Build rig hierarchy
# ---------------------------------------------------------------------------
def make_empty(name: str, location=(0.0, 0.0, 0.0)) -> bpy.types.Object:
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


root = make_empty("FairheavenSW84_Root")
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
    "FairheavenSW84_Root",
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
# 8. Export hi-res GLB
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
# 9. gltf-transform: webp + quantize (skip if COLOR_0) + prune
# ---------------------------------------------------------------------------
def find_gltf_transform() -> str:
    p = shutil.which("gltf-transform")
    if p:
        return p
    cands = ["/home/wesley/.npm/_npx/a6797f7ff67bb1f2/node_modules/.bin/gltf-transform"]
    cands += sorted(
        glob.glob(os.path.expanduser("~/.npm/_npx/*/node_modules/.bin/gltf-transform")),
        key=os.path.getmtime,
        reverse=True,
    )
    for cand in cands:
        if os.path.exists(cand):
            return cand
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
out_webp = os.path.join(work_dir, "fairheavensw84_webp.glb")
out_quant = os.path.join(work_dir, "fairheavensw84_quant.glb")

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
