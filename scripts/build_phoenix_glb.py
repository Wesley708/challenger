#!/usr/bin/env python3
"""
Builds the Babylon.js-ready rigged `public/models/phoenix_455.glb` from the CC BY 4.0
"Phoenix 455 '71 - Low poly model" by Daniel Zhabotinsky.

Source: https://sketchfab.com/3d-models/phoenix-455-71-low-poly-model-955edc733c6d44fabc0ad7c246a15896
License: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
Local GLB source: /home/wesley/Downloads/phoenix_455_71_-_low_poly_model.glb
Badge atlas sanitized copy: /tmp/opencode/phoenix/img12_masked.png (keeps only the badges this car uses;
the original sheet contained third-party brand emblems that are not used by the mesh and are stripped).

What this script does:
  1. Imports the Sketchfab GLB and joins every static body part (body, bumpers, hood, trunk, glass,
     interior, lights, plates, badges, calipers) into one mesh.
  2. Rotates the car -90 deg around Z so its front (source +X) points to Blender -Y (glTF +Z /
     Babylon +Z) and the left side (source +Y) ends up on +X, matching the game's other vehicles.
  3. Normalizes to metres: 4.84 m long, X/Z centred, wheels resting on y=0.
  4. Straightens the 4 wheels (PCA around the axle) and centres their origin so rotation.x rolls true.
  5. Creates the hierarchy expected by `extractCarRig`:
       Phoenix_Root
         BodyShell -> Phoenix_Body
         Suspension_FL -> SteerKnuckle_FL -> Wheel_FL
         Suspension_FR -> SteerKnuckle_FR -> Wheel_FR
         Suspension_RL -> Wheel_RL
         Suspension_RR -> Wheel_RR
  6. Exports a temporary hi-res GLB; optimize externally with gltf-transform
     (quantize geometry + 1024 px WebP textures) into `public/models/phoenix_455.glb`.
"""

from __future__ import annotations

import math
import os
import re
from typing import Iterable

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

SRC_GLB = "/home/wesley/Downloads/phoenix_455_71_-_low_poly_model.glb"
BADGE_ATLAS_MASKED = "/tmp/opencode/phoenix/img12_masked.png"
OUT_HIRES = "/tmp/opencode/phoenix/phoenix_rig_hires.glb"
TARGET_LENGTH = 4.84

# ---------------------------------------------------------------------------
# 1. Fresh scene + import
# ---------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC_GLB)

mesh_objects = [o for o in bpy.context.scene.objects if o.type == "MESH"]
print(f"Imported {len(mesh_objects)} mesh objects")

# ---------------------------------------------------------------------------
# 2. Sanitize the badge atlas (only the fictional PHOENIX 455 / triangle emblem used by this car)
# ---------------------------------------------------------------------------
badge_img = bpy.data.images.load(BADGE_ATLAS_MASKED, check_existing=False)
badge_img.colorspace_settings.name = "sRGB"
for mat in bpy.data.materials:
    if mat.name.startswith("Carbadges"):
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and n.image.name.startswith("Image_12"):
                n.image = badge_img

# ---------------------------------------------------------------------------
# 2b. Split the shared lamp material per lamp group so the runtime can drive
#     headlights, brake lights, indicators and reverse lamps independently.
# ---------------------------------------------------------------------------
LAMP_MAT_PREFIXES = [
    ("Phoenix445_Headlights_UCB", "Phoenix_Light_Head"),
    ("Phoenix445_Brakelights", "Phoenix_Light_Brake"),
    ("Phoenix445_Blinkers", "Phoenix_Light_Blinker"),
    ("Phoenix445_Reverse", "Phoenix_Light_Reverse"),
]
for obj in mesh_objects:
    for prefix, newname in LAMP_MAT_PREFIXES:
        if obj.name.startswith(prefix):
            for i, slot in enumerate(obj.material_slots):
                m = slot.material
                if m and m.name.startswith("UCB_Lights_and_Glass") and "Transperent" not in m.name:
                    dup = m.copy()
                    dup.name = newname
                    obj.data.materials[i] = dup
                    print(f"Split lamp material: {obj.name} -> {newname}")

# ---------------------------------------------------------------------------
# 3. Isolate wheels, apply world transforms, join body parts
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
    """Bake the object's world transform into its mesh data."""
    mw = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = mw
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=location, rotation=True, scale=True)


for obj in mesh_objects:
    apply_world(obj, location=True)

# Body: origin at world origin (all geometry already in world coords)
bpy.ops.object.select_all(action="DESELECT")
for o in body_parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = body_parts[0]
if len(body_parts) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = "Phoenix_Body"
body.data.name = "Phoenix_Body"
print(f"Joined body: {len(body.data.polygons)} faces, {len(body.material_slots)} material slots")

# Wheels: origin at geometric bounding-box centre, local axes aligned to world.
# Rename to Wheel_FL/FR/RL/RR, the names `extractCarRig` looks up to spin/steer them.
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
        f"Wheel_{key} (source): center=({center.x:.3f}, {center.y:.3f}, {center.z:.3f}) "
        f"w={mx.x - mn.x:.3f} dY={mx.y - mn.y:.3f} dZ={mx.z - mn.z:.3f}"
    )

# ---------------------------------------------------------------------------
# 4. Rotate -90 deg around Z: source front +X -> -Y (glTF +Z), source left +Y -> +X
# ---------------------------------------------------------------------------
rot_z = Matrix.Rotation(-math.pi / 2, 4, "Z")
for obj in [body, *wheel_sources.values()]:
    obj.matrix_world = rot_z @ obj.matrix_world
    apply_world(obj, location=False)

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

# ---------------------------------------------------------------------------
# 6. Straighten wheels: align the axle (PCA principal axis) with local X, re-centre on bbox
# ---------------------------------------------------------------------------
for key, wheel in wheel_sources.items():
    wme = wheel.data
    pts = np.array([tuple(v.co) for v in wme.vertices], dtype=np.float64)
    cov = np.cov((pts - pts.mean(axis=0)).T)
    eigvals, eigvecs = np.linalg.eigh(cov)
    axis = eigvecs[:, 0]
    if axis[0] < 0:
        axis = -axis
    ang_z = float(np.arctan2(axis[1], axis[0]))
    if abs(ang_z) > 1e-4:
        wme.transform(Matrix.Rotation(-ang_z, 4, "Z"))
    rot = Matrix.Rotation(-ang_z, 4, "Z")
    axis2 = rot @ Vector((float(axis[0]), float(axis[1]), float(axis[2])))
    ang_y = float(np.arctan2(axis2.z, axis2.x))
    if abs(ang_y) > 1e-4:
        wme.transform(Matrix.Rotation(ang_y, 4, "Y"))
    xs = [v.co.x for v in wme.vertices]
    ys = [v.co.y for v in wme.vertices]
    zs = [v.co.z for v in wme.vertices]
    center = Vector(((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5))
    if center.length > 1e-6:
        wme.transform(Matrix.Translation(-center))
        wheel.location = wheel.location + center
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
        f"tilt={tilt:.3f}deg loc=({wc.x:.4f},{wc.y:.4f},{wc.z:.4f}) "
        f"size=({max(xs) - min(xs):.4f},{max(ys) - min(ys):.4f},{max(zs) - min(zs):.4f})"
    )
bpy.context.view_layer.update()

body_pts = [body.matrix_world @ v.co for v in body.data.vertices]
print(
    "Body bbox metres: x", round(min(p.x for p in body_pts), 3), round(max(p.x for p in body_pts), 3),
    "y", round(min(p.y for p in body_pts), 3), round(max(p.y for p in body_pts), 3),
    "z", round(min(p.z for p in body_pts), 3), round(max(p.z for p in body_pts), 3),
)

# ---------------------------------------------------------------------------
# 7. Build the game rig hierarchy
# ---------------------------------------------------------------------------
def make_empty(name: str, location: Iterable[float] = (0.0, 0.0, 0.0)) -> bpy.types.Object:
    node = bpy.data.objects.new(name, None)
    node.empty_display_size = 0.15
    node.location = Vector(tuple(location))
    bpy.context.collection.objects.link(node)
    return node


def attach(child: bpy.types.Object, parent: bpy.types.Object) -> None:
    """Parent keeping current world transform."""
    bpy.context.view_layer.update()
    world = child.matrix_world.copy()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    child.matrix_world = world


root = make_empty("Phoenix_Root")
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

# Drop the now-empty source nodes that only wrapped the mesh objects.
for obj in list(bpy.context.scene.objects):
    if obj.type == "EMPTY" and obj.name not in {
        "Phoenix_Root",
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
# 8. Export temporary hi-res GLB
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
