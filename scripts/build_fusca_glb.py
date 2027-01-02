#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/compacto_classico.glb` from the CC BY 4.0
"Compacto Clássico 1600 (Version 1)" model by soujagah.

Source: https://sketchfab.com/3d-models/beetlefusca-version-1-cb6e82e73386448fb3b4e2dd25255a5e
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local OBJ/texture source folder: /home/wesley/fusca-3d/source/79853

What this script does:
  1. Imports the OBJ split by groups, rebuilds PBR materials (baseColor, packed
     metallicRoughness, normal) and joins the painted body into one mesh.
  2. Rotates the car 180 deg around Z so its front points to glTF +Z (Babylon +Z)
     and its left side ends up on +X, matching the game's other vehicles.
  3. Creates the vehicle hierarchy expected by `extractCarRig`:
       Fusca_Root
         BodyShell -> Fusca_Body
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
         Suspension_RL -> Wheel_RL
         Suspension_RR -> Wheel_RR
  4. Exports a temporary hi-res GLB that is then optimized by `gltf-transform`
     (1024 px WebP textures + quantized geometry) into `public/models/compacto_classico.glb`.
"""

from __future__ import annotations

import math
import os
from typing import Iterable

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

SRC_DIR = "/home/wesley/fusca-3d/source/79853"
OBJ_PATH = os.path.join(SRC_DIR, "79853.obj")
TEX_DIR = os.path.join(SRC_DIR, "textures")
OUT_HIRES = "/tmp/opencode/fusca_rig_hires.glb"

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(
    filepath=OBJ_PATH,
    forward_axis="Y",
    up_axis="Z",
    use_split_objects=True,
    use_split_groups=True,
    validate_meshes=True,
)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")


# ---------------------------------------------------------------------------
# 2. Rebuild PBR materials from the Sketchfab texture set
# ---------------------------------------------------------------------------
def build_pbr_material(mat_name: str) -> None:
    mat = bpy.data.materials.get(mat_name)
    if mat is None:
        raise RuntimeError(f"Material {mat_name} missing after OBJ import")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (420, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (40, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    def tex_node(suffix: str, colorspace: str):
        path = os.path.join(TEX_DIR, f"{mat_name}_{suffix}.png")
        if not os.path.exists(path):
            return None
        img = bpy.data.images.load(path, check_existing=True)
        img.colorspace_settings.name = colorspace
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        return node

    base = tex_node("baseColor", "sRGB")
    if base:
        base.location = (-560, 240)
        nt.links.new(base.outputs["Color"], bsdf.inputs["Base Color"])

    mr = tex_node("metallicRoughness", "Non-Color")
    if mr:
        mr.location = (-760, -80)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.location = (-420, -80)
        nt.links.new(mr.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    nrm = tex_node("normal", "Non-Color")
    if nrm:
        nrm.location = (-760, -400)
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.location = (-400, -400)
        nmap.inputs["Strength"].default_value = 1.0
        nt.links.new(nrm.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])


for material_name in ("material", "material_1", "material_2", "material_3"):
    build_pbr_material(material_name)


# ---------------------------------------------------------------------------
# 3. Join body, isolate wheels
# ---------------------------------------------------------------------------
wheel_sources: dict[str, bpy.types.Object] = {}
body_parts: list[bpy.types.Object] = []

for obj in mesh_objects:
    nm = obj.name.lower()
    if nm.startswith("wheel_"):
        # Wheel_F_L_2_0 -> FL ; Wheel_B_R_2_0 -> RR
        tokens = obj.name.split("_")
        axle = "F" if tokens[1].upper() == "F" else "R"
        side = "L" if tokens[2].upper() == "L" else "R"
        wheel_sources[f"{axle}{side}"] = obj
    else:
        body_parts.append(obj)

assert set(wheel_sources.keys()) == {"FL", "FR", "RL", "RR"}, wheel_sources.keys()
print("Wheels:", {k: v.name for k, v in wheel_sources.items()})


def join_objects(objects: list[bpy.types.Object], name: str) -> bpy.types.Object:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    return joined


body = join_objects(body_parts, "Fusca_Body")


def apply_transforms(obj: bpy.types.Object, *, location: bool) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=location, rotation=True, scale=True)


# Body origin at world origin
bpy.context.scene.cursor.location = (0.0, 0.0, 0.0)
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
apply_transforms(body, location=True)

# Wheels: origin at their geometric bounding-box centre, local axes aligned to world
for key, wheel in wheel_sources.items():
    wheel.name = f"Wheel_{key}"
    wheel.data.name = f"Wheel_{key}_Mesh"
    world_pts = [wheel.matrix_world @ v.co for v in wheel.data.vertices]
    mn = Vector((min(p.x for p in world_pts), min(p.y for p in world_pts), min(p.z for p in world_pts)))
    mx = Vector((max(p.x for p in world_pts), max(p.y for p in world_pts), max(p.z for p in world_pts)))
    center = (mn + mx) * 0.5
    bpy.ops.object.select_all(action="DESELECT")
    wheel.select_set(True)
    bpy.context.view_layer.objects.active = wheel
    bpy.context.scene.cursor.location = center
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    apply_transforms(wheel, location=False)
    print(
        f"Wheel_{key}: center=({center.x:.3f}, {center.y:.3f}, {center.z:.3f}) "
        f"width={mx.x - mn.x:.3f} diameterY={mx.y - mn.y:.3f} diameterZ={mx.z - mn.z:.3f}"
    )

# ---------------------------------------------------------------------------
# 4. Rotate 180 deg around Z so the front faces glTF +Z (Blender -Y) and
# the left side ends up on +X, then bake the rotation into the meshes.
# ---------------------------------------------------------------------------
rot_z = Matrix.Rotation(math.pi, 4, "Z")
for obj in [body, *wheel_sources.values()]:
    obj.matrix_world = rot_z @ obj.matrix_world
    apply_transforms(obj, location=False)

bpy.context.view_layer.update()

for key, wheel in wheel_sources.items():
    pts = [wheel.matrix_world @ v.co for v in wheel.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    print(
        f"After-rot Wheel_{key}: loc=({wheel.location.x:.3f}, {wheel.location.y:.3f}, {wheel.location.z:.3f}) "
        f"bbox x[{mn.x:.3f},{mx.x:.3f}] y[{mn.y:.3f},{mx.y:.3f}] z[{mn.z:.3f},{mx.z:.3f}] "
        f"radius={(mx.z - mn.z) * 0.5:.3f} halfW={(mx.x - mn.x) * 0.5:.3f}"
    )

# ---------------------------------------------------------------------------
# 4b. Normalize to metres: 4.15 m long, X/Z centred, wheels resting on y=0
# ---------------------------------------------------------------------------
all_pts = [
    o.matrix_world @ v.co
    for o in [body, *wheel_sources.values()]
    for v in o.data.vertices
]
mn_all = Vector((min(p.x for p in all_pts), min(p.y for p in all_pts), min(p.z for p in all_pts)))
mx_all = Vector((max(p.x for p in all_pts), max(p.y for p in all_pts), max(p.z for p in all_pts)))
SCALE = 4.15 / (mx_all.y - mn_all.y)
SHIFT = Vector(((mn_all.x + mx_all.x) * 0.5, (mn_all.y + mx_all.y) * 0.5, mn_all.z))
print(f"Normalizing: SCALE={SCALE:.6f} SHIFT=({SHIFT.x:.2f},{SHIFT.y:.2f},{SHIFT.z:.2f})")

for obj in [body, *wheel_sources.values()]:
    obj.data.transform(Matrix.Scale(SCALE, 4))
    obj.location = (obj.location - SHIFT) * SCALE

bpy.context.view_layer.update()
for key, wheel in wheel_sources.items():
    print(
        f"Metres Wheel_{key}: loc=({wheel.location.x:.3f}, {wheel.location.y:.3f}, {wheel.location.z:.3f}) "
        f"radius={48.126 * SCALE:.3f} halfW={(18.47 if key.startswith('F') else 15.72) * SCALE:.3f}"
    )
body_pts = [body.matrix_world @ v.co for v in body.data.vertices]
print(
    "Metres body bbox:",
    "x", round(min(p.x for p in body_pts), 3), round(max(p.x for p in body_pts), 3),
    "y", round(min(p.y for p in body_pts), 3), round(max(p.y for p in body_pts), 3),
    "z", round(min(p.z for p in body_pts), 3), round(max(p.z for p in body_pts), 3),
)


# ---------------------------------------------------------------------------
# 4b-bis. Straighten the wheels: the source model ships the front wheels
# turned ~8.4 deg (toe), so spinning them around local X made them wobble.
# Align each wheel's principal axis (PCA) with local X and re-center it on
# its bounding box so rotation.x rolls true.
# ---------------------------------------------------------------------------
for key, wheel in wheel_sources.items():
    wme = wheel.data
    pts = np.array([tuple(v.co) for v in wme.vertices], dtype=np.float64)
    cov = np.cov((pts - pts.mean(axis=0)).T)
    eigvals, eigvecs = np.linalg.eigh(cov)
    axis = eigvecs[:, 0]
    if axis[0] < 0:
        axis = -axis
    # 1) remove yaw/toe (component in Blender XY plane) around local Z
    ang_z = float(np.arctan2(axis[1], axis[0]))
    if abs(ang_z) > 1e-4:
        wme.transform(Matrix.Rotation(-ang_z, 4, "Z"))
    # 2) remove any residual camber tilt around local Y
    rot = Matrix.Rotation(-ang_z, 4, "Z")
    axis2 = rot @ Vector((float(axis[0]), float(axis[1]), float(axis[2])))
    ang_y = float(np.arctan2(axis2.z, axis2.x))
    if abs(ang_y) > 1e-4:
        wme.transform(Matrix.Rotation(ang_y, 4, "Y"))
    # 3) re-center on the aligned bounding box keeping the same world position
    xs = [v.co.x for v in wme.vertices]
    ys = [v.co.y for v in wme.vertices]
    zs = [v.co.z for v in wme.vertices]
    center = Vector(((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5))
    if center.length > 1e-6:
        wme.transform(Matrix.Translation(-center))
        wheel.location = wheel.location + center
    # Verify alignment
    pts2 = np.array([tuple(v.co) for v in wme.vertices], dtype=np.float64)
    cov2 = np.cov((pts2 - pts2.mean(axis=0)).T)
    ev, evec = np.linalg.eigh(cov2)
    ax2 = evec[:, 0]
    if ax2[0] < 0:
        ax2 = -ax2
    tilt = float(np.degrees(np.arccos(min(1.0, abs(ax2[0])))))
    wc = wheel.location
    print(
        f"Straightened Wheel_{key}: yaw_fix={np.degrees(ang_z):+.2f}deg camber_fix={np.degrees(ang_y):+.2f}deg "
        f"axis=({ax2[0]:.4f},{ax2[1]:.4f},{ax2[2]:.4f}) tilt={tilt:.3f}deg "
        f"loc=({wc.x:.3f},{wc.y:.3f},{wc.z:.3f}) "
        f"size=({max(xs)-min(xs):.3f},{max(ys)-min(ys):.3f},{max(zs)-min(zs):.3f})"
    )
bpy.context.view_layer.update()

# ---------------------------------------------------------------------------
# 4c. Assign a real transparent glass material to the window faces
# (identified via UV mask created by scripts/make_fusca_glass_mask.py)
# ---------------------------------------------------------------------------
GLASS_MASK_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "fusca_glass_mask.png"
)
mask_img = bpy.data.images.load(GLASS_MASK_PATH, check_existing=False)
mask_img.colorspace_settings.name = "Non-Color"
mask_w, mask_h = mask_img.size
mask_px = list(mask_img.pixels)  # RGBA, rows bottom-up


def mask_at(u: float, v: float) -> bool:
    x = int((u % 1.0) * mask_w) % mask_w
    y = int((v % 1.0) * mask_h) % mask_h
    return mask_px[(y * mask_w + x) * 4] > 0.5


glass_mat = bpy.data.materials.new("Glass_Fusca")
glass_mat.use_nodes = True
gnt = glass_mat.node_tree
gnt.nodes.clear()
g_out = gnt.nodes.new("ShaderNodeOutputMaterial")
g_bsdf = gnt.nodes.new("ShaderNodeBsdfPrincipled")
gnt.links.new(g_bsdf.outputs["BSDF"], g_out.inputs["Surface"])
g_bsdf.inputs["Base Color"].default_value = (0.10, 0.17, 0.20, 1.0)
g_bsdf.inputs["Roughness"].default_value = 0.06
g_bsdf.inputs["Metallic"].default_value = 0.0
g_bsdf.inputs["IOR"].default_value = 1.45
g_bsdf.inputs["Alpha"].default_value = 0.34
for attr, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
    try:
        setattr(glass_mat, attr, val)
    except Exception:
        pass
try:
    glass_mat.use_backface_culling = False
except Exception:
    pass

body_mesh = body.data
mat1_slot = next(
    i for i, m in enumerate(body_mesh.materials) if m and m.name.startswith("material_1")
)
body_mesh.materials.append(glass_mat)
glass_slot = len(body_mesh.materials) - 1
uv_data = body_mesh.uv_layers.active.data
glass_faces = 0
glass_area = 0.0
glass_cell = 0.05
glass_grid: dict[tuple[int, int, int], list[tuple[Vector, Vector]]] = {}


def gltf_vec(v: Vector) -> Vector:
    # Blender world (x, y, z) -> glTF (x, z, -y)
    return Vector((v.x, v.z, -v.y))


body_rot = body.matrix_world.to_3x3()
for poly in body_mesh.polygons:
    if poly.material_index != mat1_slot:
        continue
    uvs = [tuple(uv_data[li].uv) for li in poly.loop_indices]
    cu = sum(u for u, _ in uvs) / len(uvs)
    cv = sum(v for _, v in uvs) / len(uvs)
    samples = (
        [(cu, cv)]
        + [(cu * 0.45 + u * 0.55, cv * 0.45 + v * 0.55) for u, v in uvs]
        + [(cu * 0.35 + u * 0.65, cv * 0.35 + v * 0.65) for u, v in uvs]
    )
    hits = sum(1 for u, v in samples if mask_at(u, v))
    if hits / len(samples) < 0.65:
        continue
    world_center = body.matrix_world @ poly.center
    if world_center.z < 0.9:  # descarta o único fragmento azulado fora da cabine
        continue
    poly.material_index = glass_slot
    glass_faces += 1
    glass_area += poly.area
    gc = gltf_vec(world_center)
    gn = gltf_vec((body_rot @ poly.normal).normalized())
    gk = (int(gc.x // glass_cell), int(gc.y // glass_cell), int(gc.z // glass_cell))
    glass_grid.setdefault(gk, []).append((gc, gn))
print(f"Glass faces: {glass_faces} (area {glass_area:.3f} m2)")

# The source model duplicates every window pane as an opaque back face (material_2 /
# material_1 dirty texture 3 mm behind the glass). Left in place it blocks the view and
# makes the windshield look opaque, so delete those backing duplicates — the glass
# material is double-sided and renders visible from both outside and inside.
backing_faces: list[int] = []
for poly in body_mesh.polygons:
    if poly.material_index == glass_slot:
        continue
    wc = body.matrix_world @ poly.center
    c = gltf_vec(wc)
    n = gltf_vec((body_rot @ poly.normal).normalized())
    kx, ky, kz = int(c.x // glass_cell), int(c.y // glass_cell), int(c.z // glass_cell)
    matched = False
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for gc, gn in glass_grid.get((kx + dx, ky + dy, kz + dz), ()):
                    if (c - gc).length < 0.014 and n.dot(gn) < -0.4:
                        matched = True
                        break
                if matched:
                    break
            if matched:
                break
        if matched:
            break
    if matched:
        backing_faces.append(poly.index)
print(f"Deleted glass backing duplicates: {len(backing_faces)} faces")
if backing_faces:
    bm = bmesh.new()
    bm.from_mesh(body_mesh)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in backing_faces], context="FACES")
    bm.to_mesh(body_mesh)
    bm.free()
    body_mesh.update()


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
    """Parent keeping current world transform (Blender 4.x matrix_parent_inverse)."""
    bpy.context.view_layer.update()
    world = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    child.matrix_world = world


root = make_empty("Fusca_Root")
body_shell = make_empty("BodyShell")
attach(body_shell, root)
attach(body, body_shell)

wheel_nodes: dict[str, bpy.types.Object] = {}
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
    wheel_nodes[key] = wheel

bpy.context.view_layer.update()
for obj in bpy.context.scene.objects:
    print(f"  NODE {obj.name:<18} parent={obj.parent.name if obj.parent else '-'} loc={tuple(round(v, 3) for v in obj.location)} type={obj.type}")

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
