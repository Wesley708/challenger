#!/usr/bin/env python3
"""
Procedural Low-Poly 1970 Lancia Fulvia Rallye 1.6 HF Generator & Headless GLB Exporter.

Builds an authentic, crisp faceted low-poly Lancia Fulvia 1.6 HF ("Fanalone") with:
  - Iconic Rosso Corsa body + matte-black HF rally hood + crisp chrome waist trim
  - Signature quad round "Fanalone" headlights + twin lower Carello rally fog lamps
  - Thin-pillar panoramic Italian 3-box coupe greenhouse & tapered trunk deck
  - Flared front HF wheel arches + clean polygonal arch cutouts (zero clipping)
  - Rectangular horizontal rear taillights, slim chrome bumperettes & angled rally exhaust
  - 14-segment low-poly Cromodora magnesium alloy rally wheels + brake rotors & calipers
  - Rigged Babylon.js node hierarchy:
      Lancia_Fulvia_Rallye_Root -> BodyShell, Suspension_{FL,FR,RL,RR} -> (SteerKnuckle_{FL,FR}) -> Wheel_{tag}
"""

from __future__ import annotations

import math
import os
import pathlib
import sys
import types

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import export_i30_glb_headless as base  # noqa: E402

OUT_GLB_PATH = str(ROOT_DIR / "public" / "models" / "lancia_fulvia.glb")

# Vehicle dimensions aligned strictly with CAR_SPECS.lancia_fulvia (Blender Z-up, -Y forward, +X left)
WHEEL_FRONT_Y = -1.219
WHEEL_REAR_Y = 1.219
WHEEL_TRACK_FRONT = 0.710
WHEEL_TRACK_REAR = 0.670
WHEEL_RADIUS_F = 0.315
WHEEL_RADIUS_R = 0.315
WHEEL_WIDTH_F = 0.196
WHEEL_WIDTH_R = 0.196

ARCH_RADIUS_F = 0.372
ARCH_RADIUS_R = 0.368


def _setup_headless_bpy():
    created_materials: list[base.MaterialData] = []
    created_objects: list[base.SceneObject] = []

    def new_material(name: str) -> base.MaterialData:
        m = base.MaterialData(name)
        created_materials.append(m)
        return m

    def new_object(name: str, data=None) -> base.SceneObject:
        return base.SceneObject(name, data)

    def link_obj(obj: base.SceneObject):
        if obj not in created_objects:
            created_objects.append(obj)

    mathutils_mod = types.ModuleType("mathutils")
    mathutils_mod.Vector = base.Vector
    mathutils_mod.Matrix = base.Matrix
    mathutils_mod.Euler = base.Euler
    mathutils_mod.Quaternion = base.Quaternion

    bmesh_mod = types.ModuleType("bmesh")
    bmesh_mod.new = base.BMesh
    bmesh_mod.ops = types.SimpleNamespace(
        create_cube=base.bm_create_cube,
        create_cone=base.bm_create_cone,
        scale=base.bm_scale,
        translate=base.bm_translate,
        rotate=base.bm_rotate,
        remove_doubles=base.bm_remove_doubles,
        recalc_face_normals=base.bm_recalc_face_normals,
    )

    bpy_mod = types.ModuleType("bpy")
    bpy_mod.data = types.SimpleNamespace(
        materials=types.SimpleNamespace(new=new_material),
        meshes=types.SimpleNamespace(new=lambda name: base.MeshData(name)),
        objects=types.SimpleNamespace(new=new_object),
    )
    bpy_mod.context = types.SimpleNamespace(
        collection=types.SimpleNamespace(objects=types.SimpleNamespace(link=link_obj)),
    )

    sys.modules["bpy"] = bpy_mod
    sys.modules["bmesh"] = bmesh_mod
    sys.modules["mathutils"] = mathutils_mod
    return bpy_mod, bmesh_mod, created_objects, created_materials


def make_mat(
    bpy_mod,
    name: str,
    base_color=(0.79, 0.16, 0.16),
    metallic=0.2,
    roughness=0.28,
    alpha=1.0,
    emission=(0.0, 0.0, 0.0),
    emission_strength=0.0,
    double_sided=True,
):
    mat = bpy_mod.data.materials.new(name)
    mat.use_backface_culling = not double_sided
    if alpha < 0.999:
        mat.blend_method = "BLEND"
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (base_color[0], base_color[1], base_color[2], 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    bsdf.inputs["Emission"].default_value = (emission[0], emission[1], emission[2], 1.0)
    bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_empty(bpy_mod, name: str, location=(0.0, 0.0, 0.0), parent=None):
    obj = bpy_mod.data.objects.new(name, None)
    obj.location = base.Vector(location)
    bpy_mod.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def link_mesh(bpy_mod, bmesh_mod, name: str, bm, mat, parent=None, location=(0.0, 0.0, 0.0)):
    bmesh_mod.ops.recalc_face_normals(bm, faces=list(bm.faces))
    mesh_data = bpy_mod.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh_data)
    bm.free()
    mesh_data.materials.append(mat)
    mesh_data.use_auto_smooth = False
    for poly in mesh_data.polygons:
        poly.use_smooth = False
    obj = bpy_mod.data.objects.new(name, mesh_data)
    obj.location = base.Vector(location)
    bpy_mod.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def add_quad(bm, pts, reverse=False):
    vs = [bm.verts.new(p) for p in (reversed(pts) if reverse else pts)]
    return bm.faces.new(vs)


def add_loft(bm, ring_a, ring_b, closed=False, flip=False):
    n = len(ring_a)
    va = [bm.verts.new(p) for p in ring_a]
    vb = [bm.verts.new(p) for p in ring_b]
    limit = n if closed else n - 1
    for i in range(limit):
        j = (i + 1) % n
        pts = [va[i], va[j], vb[j], vb[i]]
        if flip:
            pts.reverse()
        bm.faces.new(pts)


def add_box(bm, bmesh_mod, sx, sy, sz, cx=0.0, cy=0.0, cz=0.0, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    res = bmesh_mod.ops.create_cube(bm, size=1.0)
    vs = res["verts"]
    bmesh_mod.ops.scale(bm, vec=(sx, sy, sz), verts=vs)
    if abs(rot_x) > 1e-6:
        bmesh_mod.ops.rotate(bm, cent=(0, 0, 0), matrix=base.Matrix.Rotation(rot_x, 3, "X"), verts=vs)
    if abs(rot_y) > 1e-6:
        bmesh_mod.ops.rotate(bm, cent=(0, 0, 0), matrix=base.Matrix.Rotation(rot_y, 3, "Y"), verts=vs)
    if abs(rot_z) > 1e-6:
        bmesh_mod.ops.rotate(bm, cent=(0, 0, 0), matrix=base.Matrix.Rotation(rot_z, 3, "Z"), verts=vs)
    bmesh_mod.ops.translate(bm, vec=(cx, cy, cz), verts=vs)
    return vs


def add_cyl(bm, bmesh_mod, segs, r1, r2, depth, cx=0.0, cy=0.0, cz=0.0, rot_x=0.0, rot_y=0.0, rot_z=0.0, cap=True):
    res = bmesh_mod.ops.create_cone(bm, cap_ends=cap, segments=segs, radius1=r1, radius2=r2, depth=depth)
    vs = res["verts"]
    if abs(rot_x) > 1e-6:
        bmesh_mod.ops.rotate(bm, cent=(0, 0, 0), matrix=base.Matrix.Rotation(rot_x, 3, "X"), verts=vs)
    if abs(rot_y) > 1e-6:
        bmesh_mod.ops.rotate(bm, cent=(0, 0, 0), matrix=base.Matrix.Rotation(rot_y, 3, "Y"), verts=vs)
    if abs(rot_z) > 1e-6:
        bmesh_mod.ops.rotate(bm, cent=(0, 0, 0), matrix=base.Matrix.Rotation(rot_z, 3, "Z"), verts=vs)
    bmesh_mod.ops.translate(bm, vec=(cx, cy, cz), verts=vs)
    return vs


def build_body_shell(bpy_mod, bmesh_mod, mats, body_group):
    """
    Constructs the iconic 1970 Lancia Fulvia Rallye 1.6 HF low-poly body shell.
    All coordinates are Blender Z-up: -Y = front, +Y = rear, +X = left, -X = right.
    """
    paint_bm = bmesh_mod.new()
    hood_bm = bmesh_mod.new()
    trim_bm = bmesh_mod.new()
    chrome_bm = bmesh_mod.new()
    glass_bm = bmesh_mod.new()
    head_bm = bmesh_mod.new()
    head_ext_bm = bmesh_mod.new()
    tail_bm = bmesh_mod.new()
    amber_bm = bmesh_mod.new()
    rev_bm = bmesh_mod.new()
    plate_bm = bmesh_mod.new()
    exhaust_bm = bmesh_mod.new()
    interior_bm = bmesh_mod.new()
    decal_bm = bmesh_mod.new()

    # ------------------------------------------------------------------
    # 1. CLAMSHELL BONNET (MATTE BLACK HF RALLY HOOD) & FRONT FENDERS
    # ------------------------------------------------------------------
    # Classic Fulvia bonnet slopes subtly forward from windshield cowl (-0.82) to grille header (-1.97)
    hood_stations = [
        # (y, hw, z_center, z_edge)
        (-1.97, 0.56, 0.625, 0.618),
        (-1.72, 0.57, 0.658, 0.648),
        (-1.30, 0.58, 0.692, 0.680),
        (-0.82, 0.60, 0.722, 0.708),
    ]
    for i in range(len(hood_stations) - 1):
        y0, hw0, zc0, ze0 = hood_stations[i]
        y1, hw1, zc1, ze1 = hood_stations[i + 1]
        r0 = [(-hw0, y0, ze0), (-hw0 * 0.45, y0, zc0), (0.0, y0, zc0 + 0.006), (hw0 * 0.45, y0, zc0), (hw0, y0, ze0)]
        r1 = [(-hw1, y1, ze1), (-hw1 * 0.45, y1, zc1), (0.0, y1, zc1 + 0.006), (hw1 * 0.45, y1, zc1), (hw1, y1, ze1)]
        add_loft(hood_bm, r0, r1)

    # Front header strip (body-colored painted nose eyebrow right above grille/headlights)
    add_quad(
        paint_bm,
        [
            (-0.71, -2.01, 0.602),
            (0.71, -2.01, 0.602),
            (0.68, -1.97, 0.620),
            (-0.68, -1.97, 0.620),
        ],
    )
    # Recessed black matte grille fascia + classic chrome slatted Fulvia radiator grille
    add_box(trim_bm, bmesh_mod, 1.36, 0.06, 0.21, cx=0.0, cy=-1.930, cz=0.500)
    add_box(chrome_bm, bmesh_mod, 0.50, 0.045, 0.165, cx=0.0, cy=-1.965, cz=0.515)
    add_box(trim_bm, bmesh_mod, 0.46, 0.050, 0.135, cx=0.0, cy=-1.967, cz=0.515)
    for k in (-1, 0, 1):
        add_box(chrome_bm, bmesh_mod, 0.45, 0.025, 0.014, cx=0.0, cy=-1.990, cz=0.515 + k * 0.036)
    # Iconic HF yellow/blue nose shield accent
    add_box(decal_bm, bmesh_mod, 0.055, 0.015, 0.068, cx=0.0, cy=-1.995, cz=0.515)

    # Lower painted front valance & matte black rally chin spoiler
    add_box(paint_bm, bmesh_mod, 1.44, 0.16, 0.175, cx=0.0, cy=-1.975, cz=0.312)
    add_box(trim_bm, bmesh_mod, 0.64, 0.06, 0.085, cx=0.0, cy=-2.05, cz=0.285)
    add_box(trim_bm, bmesh_mod, 1.46, 0.18, 0.055, cx=0.0, cy=-1.99, cz=0.205)
    # Front license plate & slim HF rally chrome corner bumperettes
    add_box(plate_bm, bmesh_mod, 0.34, 0.022, 0.095, cx=0.0, cy=-2.062, cz=0.335)
    for sign in (1.0, -1.0):
        add_box(chrome_bm, bmesh_mod, 0.18, 0.075, 0.045, cx=sign * 0.60, cy=-2.055, cz=0.365)
        add_box(trim_bm, bmesh_mod, 0.038, 0.085, 0.075, cx=sign * 0.52, cy=-2.068, cz=0.365)

    # Quad "Fanalone" Round Headlights + Twin Lower Carello Rally Fog Lamps
    # Coordinates aligned 1:1 with getHeadlightProfile('lancia_fulvia')
    for sign in (1.0, -1.0):
        # Outer large low-beam Fanalone lamp (x=±0.568, y=-1.950, z=0.519)
        add_cyl(
            head_ext_bm, bmesh_mod, 10, 0.092, 0.094, 0.065,
            cx=sign * 0.568, cy=-1.965, cz=0.519, rot_x=math.radians(90),
        )
        add_cyl(
            head_bm, bmesh_mod, 10, 0.076, 0.076, 0.055,
            cx=sign * 0.568, cy=-1.980, cz=0.519, rot_x=math.radians(90),
        )
        # Inner high-beam lamp (x=±0.389, y=-1.981, z=0.515)
        add_cyl(
            head_ext_bm, bmesh_mod, 10, 0.080, 0.082, 0.065,
            cx=sign * 0.389, cy=-1.970, cz=0.515, rot_x=math.radians(90),
        )
        add_cyl(
            head_bm, bmesh_mod, 10, 0.066, 0.066, 0.055,
            cx=sign * 0.389, cy=-1.986, cz=0.515, rot_x=math.radians(90),
        )
        # Lower Carello rally fog lamp pod (x=±0.324, y=-2.079, z=0.331)
        add_cyl(
            trim_bm, bmesh_mod, 10, 0.072, 0.074, 0.055,
            cx=sign * 0.324, cy=-2.068, cz=0.331, rot_x=math.radians(90),
        )
        add_cyl(
            head_ext_bm, bmesh_mod, 10, 0.068, 0.070, 0.022,
            cx=sign * 0.324, cy=-2.079, cz=0.331, rot_x=math.radians(90),
        )
        add_cyl(
            head_bm, bmesh_mod, 10, 0.058, 0.058, 0.028,
            cx=sign * 0.324, cy=-2.084, cz=0.331, rot_x=math.radians(90),
        )
        # Amber front corner turn indicator
        add_box(amber_bm, bmesh_mod, 0.11, 0.032, 0.030, cx=sign * 0.62, cy=-2.045, cz=0.405)

    # ------------------------------------------------------------------
    # 2. ICONIC PANORAMIC 3-BOX COUPE GREENHOUSE, PILLARS & GLASS
    # ------------------------------------------------------------------
    # Raked low-poly windshield (~11% lower greenhouse above beltline)
    add_quad(
        glass_bm,
        [
            (-0.60, -0.82, 0.708),
            (0.60, -0.82, 0.708),
            (0.53, -0.26, 1.138),
            (-0.53, -0.26, 1.138),
        ],
    )
    add_box(chrome_bm, bmesh_mod, 1.22, 0.035, 0.026, cx=0.0, cy=-0.82, cz=0.712)
    add_box(chrome_bm, bmesh_mod, 1.08, 0.032, 0.024, cx=0.0, cy=-0.26, cz=1.141)

    # Faceted low-poly roof canopy (y = -0.26 -> +0.58)
    roof_rings = [
        [(-0.55, -0.26, 1.134), (-0.26, -0.26, 1.160), (0.0, -0.26, 1.168), (0.26, -0.26, 1.160), (0.55, -0.26, 1.134)],
        [(-0.55, 0.16, 1.146), (-0.26, 0.16, 1.174), (0.0, 0.16, 1.182), (0.26, 0.16, 1.174), (0.55, 0.16, 1.146)],
        [(-0.53, 0.58, 1.130), (-0.25, 0.58, 1.156), (0.0, 0.58, 1.162), (0.25, 0.58, 1.156), (0.53, 0.58, 1.130)],
    ]
    for i in range(len(roof_rings) - 1):
        add_loft(paint_bm, roof_rings[i], roof_rings[i + 1])

    # Classic crisp raked rear backlight (y = 0.58 -> +1.18)
    add_quad(
        glass_bm,
        [
            (-0.52, 0.58, 1.130),
            (0.52, 0.58, 1.130),
            (0.60, 1.18, 0.785),
            (-0.60, 1.18, 0.785),
        ],
    )
    add_box(chrome_bm, bmesh_mod, 1.22, 0.035, 0.026, cx=0.0, cy=1.18, cz=0.788)

    for sign in (1.0, -1.0):
        # Thin Italian A-pillar
        add_quad(
            paint_bm,
            [
                (sign * 0.60, -0.82, 0.708),
                (sign * 0.66, -0.78, 0.702),
                (sign * 0.56, -0.26, 1.134),
                (sign * 0.53, -0.26, 1.138),
            ],
            reverse=(sign < 0),
        )
        # Roof cantrail
        add_quad(
            paint_bm,
            [
                (sign * 0.55, -0.26, 1.134),
                (sign * 0.57, -0.26, 1.112),
                (sign * 0.55, 0.58, 1.108),
                (sign * 0.53, 0.58, 1.130),
            ],
            reverse=(sign < 0),
        )
        # Slender C-pillar sail (clean classic notchback look)
        add_quad(
            paint_bm,
            [
                (sign * 0.53, 0.58, 1.130),
                (sign * 0.55, 0.58, 1.108),
                (sign * 0.68, 1.18, 0.768),
                (sign * 0.60, 1.18, 0.785),
            ],
            reverse=(sign < 0),
        )
        add_quad(
            paint_bm,
            [
                (sign * 0.55, 0.58, 1.108),
                (sign * 0.58, 0.50, 1.084),
                (sign * 0.72, 1.18, 0.742),
                (sign * 0.68, 1.18, 0.768),
            ],
            reverse=(sign < 0),
        )
        # Side sail panel sealing C-pillar base cleanly to quarter deck
        add_quad(
            paint_bm,
            [
                (sign * 0.58, 0.86, 0.955),
                (sign * 0.68, 1.18, 0.768),
                (sign * 0.72, 1.18, 0.742),
                (sign * 0.69, 0.85, 0.740),
            ],
            reverse=(sign < 0),
        )

        # Front door glass
        add_quad(
            glass_bm,
            [
                (sign * 0.66, -0.77, 0.715),
                (sign * 0.68, 0.14, 0.728),
                (sign * 0.56, 0.14, 1.119),
                (sign * 0.55, -0.24, 1.119),
            ],
            reverse=(sign < 0),
        )
        # Rear quarter glass (clean airy wrap)
        add_quad(
            glass_bm,
            [
                (sign * 0.68, 0.18, 0.728),
                (sign * 0.69, 0.86, 0.742),
                (sign * 0.58, 0.86, 0.955),
                (sign * 0.55, 0.56, 1.108),
                (sign * 0.56, 0.18, 1.119),
            ],
            reverse=(sign < 0),
        )

        # Thin chrome B-pillar & chrome window beltline trim
        add_box(chrome_bm, bmesh_mod, 0.024, 0.036, 0.40, cx=sign * 0.62, cy=0.16, cz=0.922, rot_y=sign * -0.25)
        add_box(chrome_bm, bmesh_mod, 0.025, 1.66, 0.020, cx=sign * 0.69, cy=0.05, cz=0.735, rot_z=sign * 0.01)

        # Classic round chrome door mirror
        add_box(chrome_bm, bmesh_mod, 0.07, 0.022, 0.022, cx=sign * 0.74, cy=-0.62, cz=0.77)
        add_cyl(
            chrome_bm, bmesh_mod, 8, 0.048, 0.052, 0.042,
            cx=sign * 0.80, cy=-0.62, cz=0.80, rot_x=math.radians(90),
        )

    # ------------------------------------------------------------------
    # 3. CRISP BELTLINE SIDES, FLARED HF FRONT ARCHES & WHEEL WELLS
    # ------------------------------------------------------------------
    for sign in (1.0, -1.0):
        # Front fender crown & side apron ahead of front arch (y = -2.01 .. -1.591)
        f_top_rings = [
            [(sign * 0.56, -1.97, 0.618), (sign * 0.68, -1.97, 0.615), (sign * 0.76, -1.97, 0.555)],
            [(sign * 0.57, -1.72, 0.648), (sign * 0.71, -1.72, 0.652), (sign * 0.79, -1.72, 0.590)],
            [(sign * 0.58, -1.59, 0.660), (sign * 0.72, -1.59, 0.672), (sign * 0.80, -1.59, 0.610)],
            [(sign * 0.58, -1.219, 0.685), (sign * 0.72, -1.219, 0.708), (sign * 0.795, -1.219, 0.678)],
            [(sign * 0.60, -0.82, 0.708), (sign * 0.72, -0.82, 0.720), (sign * 0.77, -0.82, 0.688)],
        ]
        for i in range(len(f_top_rings) - 1):
            add_loft(paint_bm, f_top_rings[i], f_top_rings[i + 1], flip=(sign < 0))

        # Front fender outer cheek ahead of arch (y = -2.01 .. -1.591)
        f_apron = [
            [(sign * 0.76, -1.97, 0.555), (sign * 0.75, -1.97, 0.235)],
            [(sign * 0.79, -1.72, 0.590), (sign * 0.77, -1.72, 0.215)],
            [(sign * 0.80, -1.59, 0.575), (sign * 0.78, -1.59, 0.210)],
        ]
        for i in range(len(f_apron) - 1):
            add_loft(paint_bm, f_apron[i], f_apron[i + 1], flip=(sign < 0))

        # Front bumper face corner seal
        add_quad(
            paint_bm,
            [
                (sign * 0.68, -2.01, 0.602),
                (sign * 0.76, -1.97, 0.555),
                (sign * 0.75, -1.97, 0.235),
                (sign * 0.68, -2.01, 0.235),
            ],
            reverse=(sign < 0),
        )

        # Front Wheel Arch Cutout + Signature Matte Black HF Flared Eyebrow
        f_in, f_out, f_top = [], [], []
        for deg in (0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180):
            rad = math.radians(deg)
            ay = WHEEL_FRONT_Y - math.cos(rad) * ARCH_RADIUS_F
            az = WHEEL_RADIUS_F + math.sin(rad) * ARCH_RADIUS_F
            if deg in (0, 180):
                az = 0.205
            flare_x = 0.818 + 0.016 * math.sin(rad)
            inner_x = 0.735
            top_y = max(-1.60, min(-0.82, ay))
            top_z = 0.610 + 0.080 * (deg / 180.0)
            f_in.append((sign * inner_x, ay, az))
            f_out.append((sign * flare_x, ay, az))
            f_top.append((sign * (flare_x - 0.025), top_y, max(az + 0.022, top_z)))
        add_loft(trim_bm, f_in, f_out, flip=(sign > 0))
        add_loft(paint_bm, f_out, f_top, flip=(sign > 0))

        # Crisp 3-box Door & Rocker Sill Panel (y = -0.847 .. +0.851)
        door_ys = [-0.847, -0.45, 0.05, 0.45, 0.851]
        door_rings = []
        for dy in door_ys:
            z_belt = 0.720 + 0.032 * ((dy + 0.847) / 1.698)
            door_rings.append([
                (sign * 0.685, dy, z_belt + 0.012),
                (sign * 0.775, dy, z_belt),
                (sign * 0.790, dy, 0.46),
                (sign * 0.750, dy, 0.205),
                (sign * 0.640, dy, 0.195),
            ])
        for i in range(len(door_rings) - 1):
            add_loft(paint_bm, door_rings[i], door_rings[i + 1], flip=(sign > 0))
        # Matte-black rocker trim + chrome waist strip + chrome door handle + white rally roundel
        add_box(trim_bm, bmesh_mod, 0.030, 1.66, 0.038, cx=sign * 0.755, cy=0.0, cz=0.208)
        add_box(chrome_bm, bmesh_mod, 0.018, 1.66, 0.018, cx=sign * 0.785, cy=0.0, cz=0.725)
        add_box(chrome_bm, bmesh_mod, 0.026, 0.14, 0.022, cx=sign * 0.792, cy=0.22, cz=0.66)
        add_cyl(
            plate_bm, bmesh_mod, 10, 0.175, 0.175, 0.008,
            cx=sign * 0.786, cy=-0.10, cz=0.47, rot_y=math.radians(90),
        )

        # Rear Wheel Arch + Flared Eyebrow
        r_in, r_out, r_top = [], [], []
        for deg in (0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180):
            rad = math.radians(deg)
            ay = WHEEL_REAR_Y - math.cos(rad) * ARCH_RADIUS_R
            az = WHEEL_RADIUS_R + math.sin(rad) * ARCH_RADIUS_R
            if deg in (0, 180):
                az = 0.205
            flare_x = 0.782 + 0.012 * math.sin(rad)
            inner_x = 0.705
            top_y = max(0.84, min(1.59, ay))
            top_z = 0.752 - 0.016 * (deg / 180.0)
            r_in.append((sign * inner_x, ay, az))
            r_out.append((sign * flare_x, ay, az))
            r_top.append((sign * (flare_x - 0.025), top_y, max(az + 0.022, top_z)))
        add_loft(trim_bm, r_in, r_out, flip=(sign > 0))
        add_loft(paint_bm, r_out, r_top, flip=(sign > 0))

        # Rear quarter top shoulder deck (connects cabin base to flared rear fender)
        add_quad(
            paint_bm,
            [
                (sign * 0.69, 0.85, 0.742),
                (sign * 0.775, 0.85, 0.752),
                (sign * 0.755, 1.59, 0.736),
                (sign * 0.68, 1.18, 0.768),
            ],
            reverse=(sign < 0),
        )

        # Rear Quarter Panel aft of rear wheel arch (y = +1.587 .. +2.02) with Fulvia's tapered tail
        q_rings = [
            [(sign * 0.76, 1.587, 0.736), (sign * 0.78, 1.587, 0.48), (sign * 0.755, 1.587, 0.205)],
            [(sign * 0.73, 1.82, 0.728), (sign * 0.75, 1.82, 0.47), (sign * 0.725, 1.82, 0.225)],
            [(sign * 0.70, 2.02, 0.718), (sign * 0.72, 2.02, 0.47), (sign * 0.69, 2.00, 0.255)],
        ]
        for i in range(len(q_rings) - 1):
            add_loft(paint_bm, q_rings[i], q_rings[i + 1], flip=(sign < 0))

    # ------------------------------------------------------------------
    # 4. CLASSIC TRUNK LID, RECTANGULAR TAILLIGHTS & RALLY EXHAUST
    # ------------------------------------------------------------------
    trunk_rings = [
        [(-0.72, 1.18, 0.755), (-0.60, 1.18, 0.785), (0.0, 1.18, 0.795), (0.60, 1.18, 0.785), (0.72, 1.18, 0.755)],
        [(-0.71, 1.62, 0.738), (-0.54, 1.62, 0.765), (0.0, 1.62, 0.775), (0.54, 1.62, 0.765), (0.71, 1.62, 0.738)],
        [(-0.70, 2.02, 0.718), (-0.50, 2.02, 0.730), (0.0, 2.02, 0.736), (0.50, 2.02, 0.730), (0.70, 2.02, 0.718)],
    ]
    for i in range(len(trunk_rings) - 1):
        add_loft(paint_bm, trunk_rings[i], trunk_rings[i + 1])

    # Crisp upright rear tail panel
    add_quad(
        paint_bm,
        [
            (-0.70, 2.02, 0.718),
            (0.70, 2.02, 0.718),
            (0.72, 2.04, 0.47),
            (-0.72, 2.04, 0.47),
        ],
    )
    add_box(paint_bm, bmesh_mod, 1.38, 0.08, 0.20, cx=0.0, cy=2.00, cz=0.37)

    # Classic rectangular Fulvia taillights aligned with CAR_SPECS.lancia_fulvia (taillightY=0.719, taillightZ=-2.046 -> y=+2.046, z=0.69)
    for sign in (1.0, -1.0):
        # Chrome bezel housing
        add_box(chrome_bm, bmesh_mod, 0.28, 0.036, 0.090, cx=sign * 0.52, cy=2.036, cz=0.685)
        # Red brake/tail lamp
        add_box(tail_bm, bmesh_mod, 0.16, 0.036, 0.068, cx=sign * 0.47, cy=2.046, cz=0.685)
        # Amber outer turn indicator + white reverse pod
        add_box(amber_bm, bmesh_mod, 0.085, 0.036, 0.068, cx=sign * 0.60, cy=2.046, cz=0.685)
        add_box(rev_bm, bmesh_mod, 0.075, 0.032, 0.038, cx=sign * 0.34, cy=2.042, cz=0.605)
        # Slim chrome rear bumperettes
        add_box(chrome_bm, bmesh_mod, 0.22, 0.070, 0.045, cx=sign * 0.56, cy=2.065, cz=0.435)
        add_box(trim_bm, bmesh_mod, 0.036, 0.080, 0.072, cx=sign * 0.47, cy=2.075, cz=0.435)

    # Recessed rear license plate & chrome trunk script bar
    add_box(chrome_bm, bmesh_mod, 0.44, 0.025, 0.024, cx=0.0, cy=2.040, cz=0.708)
    add_box(plate_bm, bmesh_mod, 0.34, 0.025, 0.11, cx=0.0, cy=2.050, cz=0.56)

    # Matte black lower rear valance & single angled HF rally exhaust matching CAR_SPECS.exhaustTips [[0.399, 0.320, -1.857]]
    add_box(trim_bm, bmesh_mod, 1.36, 0.16, 0.11, cx=0.0, cy=1.94, cz=0.28)
    add_cyl(
        exhaust_bm, bmesh_mod, 10, 0.034, 0.036, 0.26,
        cx=0.399, cy=1.94, cz=0.305, rot_x=math.radians(90), rot_z=math.radians(-10),
    )
    add_cyl(
        trim_bm, bmesh_mod, 10, 0.026, 0.026, 0.05,
        cx=0.399, cy=2.06, cz=0.305, rot_x=math.radians(90), rot_z=math.radians(-10),
    )

    # ------------------------------------------------------------------
    # 5. FLOORPAN, HALF-ARCH WHEEL WELLS & DARK RALLY INTERIOR
    # ------------------------------------------------------------------
    add_box(trim_bm, bmesh_mod, 1.24, 2.08, 0.04, cx=0.0, cy=0.0, cz=0.20)
    add_box(trim_bm, bmesh_mod, 0.86, 0.90, 0.04, cx=0.0, cy=WHEEL_FRONT_Y, cz=0.21)
    add_box(trim_bm, bmesh_mod, 0.86, 0.90, 0.04, cx=0.0, cy=WHEEL_REAR_Y, cz=0.21)

    for wy, wr, r_rad in (
        (WHEEL_FRONT_Y, ARCH_RADIUS_F - 0.030, WHEEL_RADIUS_F),
        (WHEEL_REAR_Y, ARCH_RADIUS_R - 0.030, WHEEL_RADIUS_R),
    ):
        for sign in (1.0, -1.0):
            add_box(trim_bm, bmesh_mod, 0.03, wr * 1.70, wr * 0.78, cx=sign * 0.52, cy=wy, cz=0.40)
            ww_in, ww_out = [], []
            for deg in (0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180):
                rad = math.radians(deg)
                ay = wy - math.cos(rad) * wr
                az = r_rad + math.sin(rad) * wr
                if deg in (0, 180):
                    az = 0.22
                ww_in.append((sign * 0.52, ay, az))
                ww_out.append((sign * 0.72, ay, az))
            add_loft(trim_bm, ww_in, ww_out, flip=(sign > 0))

    # Interior dashboard, wood/sport steering wheel & bucket seats
    add_box(interior_bm, bmesh_mod, 1.14, 0.34, 0.24, cx=0.0, cy=-0.56, cz=0.66)
    add_cyl(
        interior_bm, bmesh_mod, 10, 0.165, 0.165, 0.028,
        cx=0.31, cy=-0.38, cz=0.78, rot_x=math.radians(70),
    )
    for sign in (1.0, -1.0):
        add_box(interior_bm, bmesh_mod, 0.40, 0.42, 0.14, cx=sign * 0.31, cy=0.02, cz=0.36)
        add_box(interior_bm, bmesh_mod, 0.38, 0.11, 0.54, cx=sign * 0.31, cy=0.22, cz=0.63, rot_x=math.radians(-14))

    # Link all body meshes under BodyShell
    link_mesh(bpy_mod, bmesh_mod, "Fulvia_BodyPaint", paint_bm, mats["paint"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "Fulvia_MatteHood", hood_bm, mats["hood"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "Fulvia_TrimBlack", trim_bm, mats["trim"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "Fulvia_ChromeTrim", chrome_bm, mats["chrome"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "Fulvia_Glass", glass_bm, mats["glass"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "HeadlightLamps_Int", head_bm, mats["headlight"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "HeadlightLamps_Ext", head_ext_bm, mats["headlight_ext"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "TaillightLamps_Int", tail_bm, mats["taillight"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "AmberMarkerLamps", amber_bm, mats["amber"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "RearReverseLamps", rev_bm, mats["reverse"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "LicensePlate", plate_bm, mats["plate"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "ExhaustPipe", exhaust_bm, mats["exhaust"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "InteriorSilhouette", interior_bm, mats["interior"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "HF_BadgeAccent", decal_bm, mats["badge"], parent=body_group)


def create_cromodora_lowpoly_wheel(bpy_mod, bmesh_mod, name: str, mats, parent_node, radius: float, width: float, is_left: bool):
    """
    Creates a crisp 14-segment low-poly Cromodora magnesium 4-spoke/4-slot rally wheel.
    """
    wheel_spin = create_empty(bpy_mod, name, (0.0, 0.0, 0.0), parent_node)
    sign = 1.0 if is_left else -1.0
    hw = width * 0.5
    segs = 14

    # 1. Low-poly Tire
    tire_bm = bmesh_mod.new()
    r_rim = radius * 0.65
    r_sh = radius * 0.93
    prof = [
        (r_rim, -hw * 0.86),
        (r_sh, -hw * 1.00),
        (radius, -hw * 0.84),
        (radius, hw * 0.84),
        (r_sh, hw * 1.00),
        (r_rim, hw * 0.86),
    ]
    rings = []
    for r, x in prof:
        ring = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            ring.append((x, math.sin(ang) * r, math.cos(ang) * r))
        rings.append(ring)
    for i in range(len(rings)):
        j = (i + 1) % len(rings)
        add_loft(tire_bm, rings[i], rings[j], closed=True)
    link_mesh(bpy_mod, bmesh_mod, name + "_Tire", tire_bm, mats["tire"], parent=wheel_spin)

    # 2. Cromodora Magnesium Alloy Outer Rim Barrel
    rim_bm = bmesh_mod.new()
    r_inner = r_rim * 0.86
    rim_prof = [
        (r_rim + 0.008, sign * (hw * 0.92)),
        (r_rim - 0.012, sign * (hw * 0.92)),
        (r_inner, sign * (hw * 0.35)),
        (r_inner, -sign * (hw * 0.72)),
        (r_rim + 0.006, -sign * (hw * 0.82)),
        (r_rim - 0.006, -sign * (hw * 0.82)),
        (r_inner - 0.014, -sign * (hw * 0.70)),
        (r_inner - 0.014, sign * (hw * 0.35)),
    ]
    rim_rings = []
    for r, x in rim_prof:
        ring = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            ring.append((x, math.sin(ang) * r, math.cos(ang) * r))
        rim_rings.append(ring)
    for i in range(len(rim_rings)):
        j = (i + 1) % len(rim_rings)
        add_loft(rim_bm, rim_rings[i], rim_rings[j], closed=True, flip=(not is_left))

    # 4 iconic flared Cromodora star spokes + center cap
    hub_x = sign * (hw * 0.42)
    add_cyl(
        rim_bm, bmesh_mod, 8, 0.062, 0.066, 0.060,
        cx=hub_x, cy=0.0, cz=0.0, rot_y=math.radians(90),
    )
    spoke_len = r_inner - 0.050
    for k in range(4):
        ang = (k * 90.0 * math.pi) / 180.0
        r_mid = 0.050 + spoke_len * 0.5
        ym = math.cos(ang) * r_mid
        zm = math.sin(ang) * r_mid
        add_box(
            rim_bm, bmesh_mod, 0.032, 0.074, spoke_len * 1.05,
            cx=hub_x + sign * 0.008, cy=ym, cz=zm,
            rot_x=ang - math.pi * 0.5, rot_y=sign * -0.08,
        )
    link_mesh(bpy_mod, bmesh_mod, name + "_CromodoraRim", rim_bm, mats["rim"], parent=wheel_spin)

    # 3. Steel Brake Rotor
    rot_bm = bmesh_mod.new()
    add_cyl(
        rot_bm, bmesh_mod, 12, radius * 0.46, radius * 0.46, 0.020,
        cx=-sign * (hw * 0.14), cy=0.0, cz=0.0, rot_y=math.radians(90),
    )
    link_mesh(bpy_mod, bmesh_mod, name + "_BrakeRotor", rot_bm, mats["rotor"], parent=wheel_spin)
    return wheel_spin


def build_suspension_and_wheels(bpy_mod, bmesh_mod, mats, root):
    susp_group = create_empty(bpy_mod, "SuspensionAndWheels", (0.0, 0.0, 0.0), root)

    for tag, sign in (("FL", 1.0), ("FR", -1.0)):
        susp = create_empty(
            bpy_mod, f"Suspension_{tag}", (sign * WHEEL_TRACK_FRONT, WHEEL_FRONT_Y, WHEEL_RADIUS_F), susp_group
        )
        arm_bm = bmesh_mod.new()
        add_box(arm_bm, bmesh_mod, 0.28, 0.11, 0.022, cx=-sign * 0.16, cy=0.0, cz=-0.07)
        add_cyl(arm_bm, bmesh_mod, 6, 0.022, 0.022, 0.32, cx=-sign * 0.11, cy=0.0, cz=0.15, rot_y=sign * -0.15)
        link_mesh(bpy_mod, bmesh_mod, f"ControlArm_{tag}", arm_bm, mats["trim"], parent=susp)

        knuckle = create_empty(bpy_mod, f"SteerKnuckle_{tag}", (0.0, 0.0, 0.0), susp)
        cal_bm = bmesh_mod.new()
        add_box(cal_bm, bmesh_mod, 0.048, 0.076, 0.112, cx=-sign * 0.02, cy=0.095, cz=0.02, rot_x=math.radians(12))
        link_mesh(bpy_mod, bmesh_mod, f"BrakeCaliper_{tag}", cal_bm, mats["caliper"], parent=knuckle)

        create_cromodora_lowpoly_wheel(
            bpy_mod, bmesh_mod, f"Wheel_{tag}", mats, knuckle,
            radius=WHEEL_RADIUS_F, width=WHEEL_WIDTH_F, is_left=(sign > 0),
        )

    for tag, sign in (("RL", 1.0), ("RR", -1.0)):
        susp = create_empty(
            bpy_mod, f"Suspension_{tag}", (sign * WHEEL_TRACK_REAR, WHEEL_REAR_Y, WHEEL_RADIUS_R), susp_group
        )
        arm_bm = bmesh_mod.new()
        add_box(arm_bm, bmesh_mod, 0.28, 0.12, 0.024, cx=-sign * 0.16, cy=0.0, cz=-0.06)
        link_mesh(bpy_mod, bmesh_mod, f"ControlArm_{tag}", arm_bm, mats["trim"], parent=susp)

        cal_bm = bmesh_mod.new()
        add_box(cal_bm, bmesh_mod, 0.048, 0.076, 0.112, cx=-sign * 0.02, cy=-0.095, cz=0.02, rot_x=math.radians(-12))
        link_mesh(bpy_mod, bmesh_mod, f"BrakeCaliper_{tag}", cal_bm, mats["caliper"], parent=susp)

        create_cromodora_lowpoly_wheel(
            bpy_mod, bmesh_mod, f"Wheel_{tag}", mats, susp,
            radius=WHEEL_RADIUS_R, width=WHEEL_WIDTH_R, is_left=(sign > 0),
        )


def build_lowpoly_lancia_glb(out_path: str = OUT_GLB_PATH) -> None:
    bpy_mod, bmesh_mod, created_objects, created_materials = _setup_headless_bpy()

    mats = {
        "paint": make_mat(bpy_mod, "CarPaint_FulviaRed", base_color=(0.788, 0.165, 0.165), metallic=0.18, roughness=0.28),
        "hood": make_mat(bpy_mod, "Trim_DarkMatteHood", base_color=(0.040, 0.042, 0.048), metallic=0.04, roughness=0.82),
        "trim": make_mat(bpy_mod, "Trim_DarkAnodized", base_color=(0.036, 0.039, 0.046), metallic=0.04, roughness=0.78),
        "chrome": make_mat(bpy_mod, "Chrome_Mirror", base_color=(0.88, 0.91, 0.94), metallic=0.92, roughness=0.14),
        "glass": make_mat(bpy_mod, "Cabin_Glass_Smoked", base_color=(0.015, 0.020, 0.028), metallic=0.10, roughness=0.08, alpha=0.80),
        "headlight": make_mat(bpy_mod, "Lamp_Headlight_Fulvia_Int", base_color=(0.98, 0.95, 0.86), metallic=0.10, roughness=0.12, emission=(1.0, 0.94, 0.80), emission_strength=1.4),
        "headlight_ext": make_mat(bpy_mod, "Lamp_Headlight_Fulvia_Ext", base_color=(0.88, 0.90, 0.94), metallic=0.88, roughness=0.16),
        "taillight": make_mat(bpy_mod, "Lamp_Taillight_Fulvia_Int", base_color=(0.62, 0.04, 0.03), metallic=0.08, roughness=0.22, emission=(0.88, 0.08, 0.02), emission_strength=1.2),
        "amber": make_mat(bpy_mod, "Lamp_AmberMarker", base_color=(0.92, 0.48, 0.04), metallic=0.08, roughness=0.25, emission=(0.95, 0.45, 0.02), emission_strength=0.6),
        "reverse": make_mat(bpy_mod, "Lamp_WhiteReverse", base_color=(0.92, 0.94, 0.96), metallic=0.05, roughness=0.25),
        "plate": make_mat(bpy_mod, "Plate_White", base_color=(0.88, 0.89, 0.90), metallic=0.02, roughness=0.55),
        "exhaust": make_mat(bpy_mod, "Exhaust_HeatSteel", base_color=(0.58, 0.54, 0.50), metallic=0.88, roughness=0.26),
        "interior": make_mat(bpy_mod, "Interior_Vinyl", base_color=(0.035, 0.038, 0.045), metallic=0.02, roughness=0.82),
        "tire": make_mat(bpy_mod, "Tire_Rubber", base_color=(0.032, 0.035, 0.042), metallic=0.0, roughness=0.85),
        "rim": make_mat(bpy_mod, "Wheel_FulviaAlloy", base_color=(0.76, 0.72, 0.60), metallic=0.78, roughness=0.26),
        "rotor": make_mat(bpy_mod, "Brake_RotorSteel", base_color=(0.55, 0.58, 0.62), metallic=0.88, roughness=0.28),
        "caliper": make_mat(bpy_mod, "Brake_CaliperRed", base_color=(0.78, 0.06, 0.04), metallic=0.30, roughness=0.28),
        "badge": make_mat(bpy_mod, "Badge_HFYellow", base_color=(0.95, 0.78, 0.08), metallic=0.25, roughness=0.32),
    }

    root = create_empty(bpy_mod, "Lancia_Fulvia_Rallye_Root", (0.0, 0.0, 0.0))
    body_group = create_empty(bpy_mod, "BodyShell", (0.0, 0.0, 0.0), root)
    build_body_shell(bpy_mod, bmesh_mod, mats, body_group)
    build_suspension_and_wheels(bpy_mod, bmesh_mod, mats, root)

    total_verts = sum(len(o.data.vertices) for o in created_objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in created_objects if o.type == "MESH")
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    base.export_glb_scene(created_objects, created_materials, os.path.abspath(out_path))
    print(f"LANCIA_LOWPOLY_GLB_OK path={out_path} verts={total_verts} polys={total_polys} bytes={os.path.getsize(out_path)}")


if __name__ == "__main__":
    build_lowpoly_lancia_glb()
