#!/usr/bin/env python3
"""
Procedural Low-Poly 1975 Porsche 911 Turbo (930) Generator & Headless GLB Exporter.

Builds a crisp, watertight faceted low-poly Porsche 930 Turbo with:
  - Continuous watertight center hood, nose bridge, front valance & impact bumper (zero front gap)
  - Iconic rounded sloped "frog-eye" front fender barrels with 12-sided chrome/glass headlights
  - Teardrop 911 fastback greenhouse with seamless swept C-pillars & smoked glass
  - Flared widebody 930 rear haunches using smooth radial arch topology (zero pinching)
  - Solid integrated "Whale-Tail" rear spoiler (zero see-through gap underneath)
  - Ruby-red center reflector panel + segmented outer brake, amber & reverse taillights
  - 14-segment low-poly Fuchs 5-spoke deep-dish wheels + brake rotors & red calipers
  - Rigged Babylon.js node hierarchy:
      Porsche_930_Turbo_Root -> BodyShell, Suspension_{FL,FR,RL,RR} -> (SteerKnuckle_{FL,FR}) -> Wheel_{tag}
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

OUT_GLB_PATH = str(ROOT_DIR / "public" / "models" / "porsche_911.glb")

# Vehicle dimensions aligned with CAR_SPECS.porsche_911 (Blender Z-up, -Y forward, +X left)
WHEEL_FRONT_Y = -1.163
WHEEL_REAR_Y = 1.163
WHEEL_TRACK_FRONT = 0.818
WHEEL_TRACK_REAR = 0.868
WHEEL_RADIUS_F = 0.322
WHEEL_RADIUS_R = 0.322
WHEEL_WIDTH_F = 0.260
WHEEL_WIDTH_R = 0.315

ARCH_RADIUS_F = 0.368
ARCH_RADIUS_R = 0.370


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
    base_color=(0.75, 0.78, 0.82),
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


def add_tri(bm, pts, reverse=False):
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


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def build_body_shell(bpy_mod, bmesh_mod, mats, body_group):
    """
    Watertight muscular low-poly 1975 Porsche 911 Turbo (930) shell.
    All coordinates are Blender Z-up: -Y = front, +Y = rear, +X = left, -X = right.
    """
    paint_bm = bmesh_mod.new()
    trim_bm = bmesh_mod.new()
    gloss_bm = bmesh_mod.new()
    chrome_bm = bmesh_mod.new()
    glass_bm = bmesh_mod.new()
    head_bm = bmesh_mod.new()
    tail_bm = bmesh_mod.new()
    reflector_bm = bmesh_mod.new()
    rev_bm = bmesh_mod.new()
    amber_bm = bmesh_mod.new()
    plate_bm = bmesh_mod.new()
    exhaust_bm = bmesh_mod.new()
    interior_bm = bmesh_mod.new()

    # ------------------------------------------------------------------
    # 1. TUCKED SLOPING FRUNK HOOD, CURVED NOSE & WIDE 930 AIR-DAM BUMPER
    # ------------------------------------------------------------------
    def hood_profile_at_y(y: float):
        # Iconic low sloping 911 center hood sunken well below the twin cannon fenders
        pts = [
            (-2.020, 0.420, 0.275, 0.280),
            (-1.945, 0.425, 0.398, 0.394),
            (-1.790, 0.440, 0.478, 0.472),
            (-1.531, 0.468, 0.566, 0.562),
            (-1.163, 0.498, 0.640, 0.638),
            (-0.795, 0.535, 0.714, 0.716),
        ]
        if y <= pts[0][0]:
            return pts[0][1], pts[0][2], pts[0][3]
        for k in range(len(pts) - 1):
            y0, hw0, zc0, ze0 = pts[k]
            y1, hw1, zc1, ze1 = pts[k + 1]
            if y <= y1:
                t = (y - y0) / (y1 - y0)
                return lerp(hw0, hw1, t), lerp(zc0, zc1, t), lerp(ze0, ze1, t)
        return pts[-1][1], pts[-1][2], pts[-1][3]

    # Sample hood at EXACT same Y stations as front fender arch (zero T-junction slivers!)
    arch_y_stations = [WHEEL_FRONT_Y - math.cos(math.pi * (s / 10.0)) * ARCH_RADIUS_F for s in range(11)]
    hood_y_list = [-2.020, -1.945, -1.790] + arch_y_stations
    center_profile = [(-1.995, 0.415, 0.192, 0.196)]
    for yy in hood_y_list:
        hw, zc, ze = hood_profile_at_y(yy)
        center_profile.append((yy, hw, zc, ze))

    for i in range(len(center_profile) - 1):
        y0, hw0, zc0, ze0 = center_profile[i]
        y1, hw1, zc1, ze1 = center_profile[i + 1]
        r0 = [(-hw0, y0, ze0), (-hw0 * 0.48, y0, lerp(zc0, ze0, 0.25)), (0.0, y0, zc0), (hw0 * 0.48, y0, lerp(zc0, ze0, 0.25)), (hw0, y0, ze0)]
        r1 = [(-hw1, y1, ze1), (-hw1 * 0.48, y1, lerp(zc1, ze1, 0.25)), (0.0, y1, zc1), (hw1 * 0.48, y1, lerp(zc1, ze1, 0.25)), (hw1, y1, ze1)]
        add_loft(paint_bm, r0, r1)

    # Low-profile Porsche crest shield on front nose + crisp twin windshield wipers at cowl
    add_box(gloss_bm, bmesh_mod, 0.036, 0.044, 0.008, cx=0.0, cy=-1.895, cz=0.440, rot_x=math.radians(30))
    add_box(amber_bm, bmesh_mod, 0.024, 0.032, 0.009, cx=0.0, cy=-1.895, cz=0.441, rot_x=math.radians(30))
    for wx in (-0.21, 0.21):
        add_box(trim_bm, bmesh_mod, 0.34, 0.018, 0.015, cx=wx, cy=-0.815, cz=0.728, rot_z=math.radians(6))

    # Seamless wide contoured 930 Turbo front impact bumper wrapping flush into front cheeks
    fb_stations = [
        (-0.835, -1.785, -1.785),
        (-0.795, -1.975, -1.895),
        (-0.600, -2.055, -1.965),
        (0.000, -2.072, -1.980),
        (0.600, -2.055, -1.965),
        (0.795, -1.975, -1.895),
        (0.835, -1.785, -1.785),
    ]
    fb_rings = []
    for bx, by_out, by_in in fb_stations:
        fb_rings.append([
            (bx, by_in, 0.275),
            (bx, by_in, 0.372),
            (bx, by_out, 0.372),
            (bx, by_out, 0.275),
        ])
    for i in range(len(fb_rings) - 1):
        add_loft(paint_bm, fb_rings[i], fb_rings[i + 1], closed=True)
    for end_ring, rev in ((fb_rings[0], False), (fb_rings[-1], True)):
        vs = [paint_bm.verts.new(p) for p in (reversed(end_ring) if rev else end_ring)]
        paint_bm.faces.new(vs)

    # Recessed black center rub-strip + front plate pad
    add_box(trim_bm, bmesh_mod, 0.94, 0.032, 0.036, cx=0.0, cy=-2.062, cz=0.324)
    add_box(trim_bm, bmesh_mod, 0.34, 0.038, 0.068, cx=0.0, cy=-2.062, cz=0.322)

    # Deep 930 Turbo Front Chin Air-Dam / Lower Valance + Oil-Cooler Grille + Chin Splitter
    airdam_stations = [
        (-0.825, -1.760, -1.760),
        (-0.785, -1.945, -1.870),
        (-0.580, -2.020, -1.930),
        (0.000, -2.036, -1.945),
        (0.580, -2.020, -1.930),
        (0.785, -1.945, -1.870),
        (0.825, -1.760, -1.760),
    ]
    ad_rings = []
    for bx, by_out, by_in in airdam_stations:
        ad_rings.append([
            (bx, by_in, 0.190),
            (bx, by_in, 0.278),
            (bx, by_out, 0.278),
            (bx, by_out, 0.190),
        ])
    for i in range(len(ad_rings) - 1):
        add_loft(paint_bm, ad_rings[i], ad_rings[i + 1], closed=True)
    for end_ring, rev in ((ad_rings[0], False), (ad_rings[-1], True)):
        vs = [paint_bm.verts.new(p) for p in (reversed(end_ring) if rev else end_ring)]
        paint_bm.faces.new(vs)

    # Central oil-cooler grille + matte black chin lip hugging air-dam curve
    add_box(trim_bm, bmesh_mod, 0.74, 0.044, 0.056, cx=0.0, cy=-2.018, cz=0.232)
    for k in range(3):
        add_box(gloss_bm, bmesh_mod, 0.72, 0.016, 0.011, cx=0.0, cy=-2.035, cz=0.215 + k * 0.017)
    add_box(trim_bm, bmesh_mod, 1.54, 0.13, 0.032, cx=0.0, cy=-1.988, cz=0.178)

    for sign in (1.0, -1.0):
        # Dual-pod amber turn signal + white outer marker lamp set flush in curved outer bumper
        add_box(trim_bm, bmesh_mod, 0.235, 0.034, 0.046, cx=sign * 0.590, cy=-2.050, cz=0.324, rot_z=sign * 0.14)
        add_box(amber_bm, bmesh_mod, 0.140, 0.034, 0.034, cx=sign * 0.555, cy=-2.056, cz=0.324, rot_z=sign * 0.14)
        add_box(rev_bm, bmesh_mod, 0.072, 0.034, 0.034, cx=sign * 0.665, cy=-2.043, cz=0.324, rot_z=sign * 0.14)

        # Recessed lower Porsche fog lamp + outer brake-cooling intake slot
        add_box(trim_bm, bmesh_mod, 0.170, 0.038, 0.054, cx=sign * 0.500, cy=-2.008, cz=0.234, rot_z=sign * 0.09)
        add_box(head_bm, bmesh_mod, 0.142, 0.024, 0.038, cx=sign * 0.500, cy=-2.022, cz=0.234, rot_z=sign * 0.09)
        add_box(gloss_bm, bmesh_mod, 0.120, 0.036, 0.046, cx=sign * 0.680, cy=-1.982, cz=0.232, rot_z=sign * 0.24)

        # Tucked black accordion bellows + wrapped splitter wing + inner front wheel-well liner
        add_box(trim_bm, bmesh_mod, 0.022, 0.054, 0.088, cx=sign * 0.832, cy=-1.785, cz=0.324, rot_z=sign * -0.18)
        add_quad(
            trim_bm,
            [
                (sign * 0.77, -2.020, 0.194),
                (sign * 0.83, -1.750, 0.194),
                (sign * 0.83, -1.750, 0.162),
                (sign * 0.77, -2.020, 0.162),
            ],
            reverse=(sign < 0),
        )
        add_quad(
            trim_bm,
            [
                (sign * 0.42, -1.960, 0.195),
                (sign * 0.82, -1.760, 0.195),
                (sign * 0.900, -1.531, 0.195),
                (sign * 0.50, -1.531, 0.195),
            ],
            reverse=(sign > 0),
        )

    # ------------------------------------------------------------------
    # 2. MUSCULAR WIDEBODY FRONT FENDERS + ROUNDED "FROG-EYE" HEADLIGHTS
    # ------------------------------------------------------------------
    for sign in (1.0, -1.0):
        # Smooth sculpted tubular cannon fender nose tapering cleanly under headlight without clipping bezel
        front_barrel = [
            (-2.020, 0.515, 0.635, 0.735, 0.735, 0.365, 0.388, 0.352, 0.205),
            (-1.945, 0.525, 0.652, 0.785, 0.780, 0.482, 0.512, 0.468, 0.205),
            (-1.790, 0.540, 0.672, 0.845, 0.835, 0.618, 0.670, 0.585, 0.198),
            (-1.531, 0.562, 0.702, 0.905, 0.900, 0.654, 0.704, 0.618, 0.195),
        ]
        barrel_rings = []
        for yy, xw, xc, xo, xl, zw, zc, zo, zl in front_barrel:
            hi_x, _, hi_z = hood_profile_at_y(yy)
            barrel_rings.append([
                (sign * hi_x, yy, hi_z),
                (sign * xw, yy, zw),
                (sign * xc, yy, zc),
                (sign * xo, yy, zo),
                (sign * xl, yy, zl),
            ])
        for i in range(len(barrel_rings) - 1):
            add_loft(paint_bm, barrel_rings[i], barrel_rings[i + 1], flip=(sign < 0))

        # Flared 3-tier Widebody Front Wheel Arch (y = -1.531 .. -0.795) sharing exact vertices with door!
        f_sh_pts = []
        f_cheek = []
        f_arch_out = []
        f_arch_in = []
        steps = 10
        for s in range(steps + 1):
            t = s / steps
            rad = math.pi * t
            ay = WHEEL_FRONT_Y - math.cos(rad) * ARCH_RADIUS_F
            az = WHEEL_RADIUS_F + math.sin(rad) * ARCH_RADIUS_F
            if s in (0, steps):
                az = 0.195
            sy = ay
            sx_in, _, sz_in = hood_profile_at_y(sy)
            sx_wall = lerp(0.562, 0.625, t)
            sz_wall = lerp(0.654, 0.720, t) + 0.018 * math.sin(rad)
            sx_cr = lerp(0.702, 0.765, t) + 0.024 * math.sin(rad)
            sz_cr = lerp(0.704, 0.726, t) + 0.024 * math.sin(rad)
            sx_out = lerp(0.905, 0.885, t) + 0.044 * math.sin(rad)
            sz_out = max(az + 0.026, lerp(0.618, 0.720, t))
            f_sh_pts.append((
                (sign * sx_in, sy, sz_in),
                (sign * sx_wall, sy, sz_wall),
                (sign * sx_cr, sy, sz_cr),
                (sign * sx_out, sy, sz_out),
            ))

            flare_x = 0.942 + 0.028 * math.sin(rad)
            f_arch_out.append((sign * flare_x, ay, az))
            f_arch_in.append((sign * 0.815, ay, az))

            if s == 0:
                cheek_x, cheek_z = 0.900, 0.405
            elif s == steps:
                cheek_x, cheek_z = 0.900, 0.440
            else:
                cheek_x = lerp(flare_x, sx_out, 0.42) + 0.016 * (1.0 - 0.5 * math.sin(rad))
                cheek_z = lerp(az, sz_out, 0.52)
            f_cheek.append((sign * cheek_x, ay, cheek_z))

        for s in range(steps):
            add_loft(paint_bm, f_sh_pts[s], f_sh_pts[s + 1], flip=(sign < 0))
            add_quad(
                paint_bm,
                [f_sh_pts[s][3], f_sh_pts[s + 1][3], f_cheek[s + 1], f_cheek[s]],
                reverse=(sign < 0),
            )
            add_quad(
                paint_bm,
                [f_cheek[s], f_cheek[s + 1], f_arch_out[s + 1], f_arch_out[s]],
                reverse=(sign < 0),
            )
            add_quad(
                trim_bm,
                [f_arch_out[s], f_arch_out[s + 1], f_arch_in[s + 1], f_arch_in[s]],
                reverse=(sign < 0),
            )

        # Seal small lower corners at front/rear of front arch seamlessly into adjacent panels
        add_tri(
            paint_bm,
            [f_cheek[0], (sign * 0.900, -1.531, 0.195), f_arch_out[0]],
            reverse=(sign < 0),
        )
        add_tri(
            paint_bm,
            [f_cheek[-1], f_arch_out[-1], (sign * 0.880, -0.795, 0.195)],
            reverse=(sign < 0),
        )

        # Iconic 911 "Frog-Eye" Headlight Cannon seated cleanly atop front fender nose
        hl_cx = sign * 0.662
        hl_cy = -1.922
        hl_cz = 0.562
        hl_tilt = math.radians(-24.0)
        hl_rot = math.radians(90) + hl_tilt
        add_cyl(
            paint_bm, bmesh_mod, 12, 0.098, 0.100, 0.165,
            cx=hl_cx, cy=hl_cy + 0.066, cz=hl_cz - 0.024, rot_x=hl_rot,
        )
        add_cyl(
            chrome_bm, bmesh_mod, 12, 0.095, 0.096, 0.036,
            cx=hl_cx, cy=hl_cy - 0.012, cz=hl_cz + 0.005, rot_x=hl_rot,
        )
        add_cyl(
            gloss_bm, bmesh_mod, 12, 0.083, 0.083, 0.032,
            cx=hl_cx, cy=hl_cy - 0.016, cz=hl_cz + 0.006, rot_x=hl_rot,
        )
        add_cyl(
            head_bm, bmesh_mod, 12, 0.075, 0.077, 0.034,
            cx=hl_cx, cy=hl_cy - 0.020, cz=hl_cz + 0.008, rot_x=hl_rot,
        )
        add_box(trim_bm, bmesh_mod, 0.018, 0.022, 0.016, cx=hl_cx, cy=-1.958, cz=0.454)

    # ------------------------------------------------------------------
    # 3. WASP-WAIST DOOR, SCULPTED SILL & MUSCULAR 930 WIDEBODY HAUNCHES
    # ------------------------------------------------------------------
    for sign in (1.0, -1.0):
        # Coke-bottle door (y = -0.795 .. +0.793):
        # Tucked wasp-waist (~0.795) flaring smoothly out to dramatic 930 widebody hip (~1.018 -> 1.048)!
        door_stations = [
            (-0.795, 0.625, 0.885, 0.900, 0.880, 0.720, 0.440),
            (-0.360, 0.630, 0.798, 0.824, 0.805, 0.734, 0.445),
            (0.080,  0.645, 0.796, 0.822, 0.805, 0.745, 0.450),
            (0.460,  0.672, 0.865, 0.908, 0.880, 0.758, 0.455),
            (0.793,  0.715, 0.970, 1.012, 0.990, 0.768, 0.460),
        ]
        door_rings = []
        for dy, x_in, x_belt, x_mid, x_sill, z_belt, z_mid in door_stations:
            door_rings.append([
                (sign * x_in, dy, z_belt + 0.008),
                (sign * x_belt, dy, z_belt),
                (sign * x_mid, dy, z_mid),
                (sign * x_sill, dy, 0.195),
                (sign * 0.68, dy, 0.175),
            ])
        for i in range(len(door_rings) - 1):
            add_loft(paint_bm, door_rings[i], door_rings[i + 1], flip=(sign > 0))

        # Matte black door sill trim + flush recessed Porsche door handle
        add_box(trim_bm, bmesh_mod, 0.032, 1.54, 0.038, cx=sign * 0.815, cy=-0.02, cz=0.186)
        add_box(trim_bm, bmesh_mod, 0.024, 0.15, 0.022, cx=sign * 0.814, cy=0.20, cz=0.695)

        # Clean, crisp 930 Turbo black stone-guard shark fin sitting 8mm proud of curved flare cheek
        add_tri(
            trim_bm,
            [(sign * 0.942, 0.610, 0.205), (sign * 1.000, 0.793, 0.205), (sign * 1.022, 0.798, 0.455)],
            reverse=(sign < 0),
        )
        add_tri(
            trim_bm,
            [(sign * 0.942, 0.610, 0.205), (sign * 1.022, 0.798, 0.455), (sign * 0.968, 0.640, 0.390)],
            reverse=(sign < 0),
        )

        # Muscular 1.048m Widebody Rear Haunch & Flared Arch (y = +0.793 .. +1.533)
        r_sh_pts = []
        r_cheek = []
        r_arch_out = []
        r_arch_in = []
        steps = 10
        for s in range(steps + 1):
            t = s / steps
            rad = math.pi * t
            ay = WHEEL_REAR_Y - math.cos(rad) * ARCH_RADIUS_R
            az = WHEEL_RADIUS_R + math.sin(rad) * ARCH_RADIUS_R
            if s in (0, steps):
                az = 0.195
            sy = ay
            sx_in = lerp(0.715, 0.745, t)
            sz_in = lerp(0.774, 0.766, t)
            sx_cr = lerp(0.875, 0.892, t) + 0.034 * math.sin(rad)
            sz_cr = lerp(0.770, 0.758, t) + 0.020 * math.sin(rad)
            sx_out = lerp(0.970, 0.960, t) + 0.050 * math.sin(rad)
            sz_out = max(az + 0.024, lerp(0.768, 0.742, t))
            r_sh_pts.append(((sign * sx_in, sy, sz_in), (sign * sx_cr, sy, sz_cr), (sign * sx_out, sy, sz_out)))

            flare_x = 1.018 + 0.030 * math.sin(rad)
            r_arch_out.append((sign * flare_x, ay, az))
            r_arch_in.append((sign * 0.880, ay, az))

            if s == 0:
                cheek_x, cheek_z = 1.012, 0.460
            elif s == steps:
                cheek_x, cheek_z = 1.012, 0.495
            else:
                cheek_x = lerp(flare_x, sx_out, 0.42) + 0.018 * (1.0 - 0.5 * math.sin(rad))
                cheek_z = lerp(az, sz_out, 0.52)
            r_cheek.append((sign * cheek_x, ay, cheek_z))

        for s in range(steps):
            add_loft(paint_bm, r_sh_pts[s], r_sh_pts[s + 1], flip=(sign < 0))
            add_quad(
                paint_bm,
                [r_sh_pts[s][2], r_sh_pts[s + 1][2], r_cheek[s + 1], r_cheek[s]],
                reverse=(sign < 0),
            )
            add_quad(
                paint_bm,
                [r_cheek[s], r_cheek[s + 1], r_arch_out[s + 1], r_arch_out[s]],
                reverse=(sign < 0),
            )
            add_quad(
                trim_bm,
                [r_arch_out[s], r_arch_out[s + 1], r_arch_in[s + 1], r_arch_in[s]],
                reverse=(sign < 0),
            )

        # Seal small lower sill transition at leading corner (y = +0.793) into door lower edge
        add_tri(
            paint_bm,
            [r_cheek[0], r_arch_out[0], (sign * 0.990, 0.793, 0.195)],
            reverse=(sign < 0),
        )

        # Widebody Rear Quarter Panel aft of rear wheel arch (y = +1.533 .. +2.075), sealed bottom to chassis
        q_rings = [
            [(sign * 0.745, 1.533, 0.766), (sign * 0.960, 1.533, 0.742), (sign * 1.012, 1.533, 0.495), (sign * 1.018, 1.533, 0.195), (sign * 0.880, 1.533, 0.195)],
            [(sign * 0.742, 1.810, 0.750), (sign * 0.928, 1.810, 0.730), (sign * 0.968, 1.810, 0.490), (sign * 0.945, 1.810, 0.215), (sign * 0.740, 1.810, 0.215)],
            [(sign * 0.740, 2.075, 0.728), (sign * 0.885, 2.075, 0.718), (sign * 0.905, 2.075, 0.485), (sign * 0.870, 2.050, 0.245), (sign * 0.680, 2.045, 0.245)],
        ]
        for i in range(len(q_rings) - 1):
            add_loft(paint_bm, q_rings[i], q_rings[i + 1], flip=(sign < 0))

    # ------------------------------------------------------------------
    # 4. ICONIC CURVED 911 "FLYLINE" FASTBACK GREENHOUSE & ALMOND GLASS
    # ------------------------------------------------------------------
    # Windshield rakes gracefully from cowl (y=-0.795) up to curved roof header (y=-0.30)
    add_quad(
        glass_bm,
        [
            (-0.555, -0.795, 0.720),
            (0.555, -0.795, 0.720),
            (0.490, -0.300, 1.124),
            (-0.490, -0.300, 1.124),
        ],
    )
    add_box(trim_bm, bmesh_mod, 1.12, 0.032, 0.024, cx=0.0, cy=-0.795, cz=0.724)

    # Curved 4-station Arched 911 Roof Dome (smooth curved flyline, zero flat slab!)
    roof_rings = [
        [(-0.515, -0.300, 1.116), (-0.25, -0.300, 1.142), (0.0, -0.300, 1.150), (0.25, -0.300, 1.142), (0.515, -0.300, 1.116)],
        [(-0.520, -0.040, 1.152), (-0.25, -0.040, 1.178), (0.0, -0.040, 1.186), (0.25, -0.040, 1.178), (0.520, -0.040, 1.152)],
        [(-0.510,  0.210, 1.142), (-0.24,  0.210, 1.168), (0.0,  0.210, 1.176), (0.24,  0.210, 1.168), (0.510,  0.210, 1.142)],
        [(-0.490,  0.440, 1.108), (-0.23,  0.440, 1.132), (0.0,  0.440, 1.140), (0.23,  0.440, 1.132), (0.490,  0.440, 1.108)],
    ]
    for i in range(len(roof_rings) - 1):
        add_loft(paint_bm, roof_rings[i], roof_rings[i + 1])

    # Sweeping 4-station Fastback Backlight Glass (y = +0.44 -> +1.36) following continuous flyline curve
    rw_rings = [
        [(-0.465, 0.440, 1.106), (0.0, 0.440, 1.135), (0.465, 0.440, 1.106)],
        [(-0.475, 0.740, 1.018), (0.0, 0.740, 1.044), (0.475, 0.740, 1.018)],
        [(-0.490, 1.050, 0.922), (0.0, 1.050, 0.944), (0.490, 1.050, 0.922)],
        [(-0.505, 1.360, 0.828), (0.0, 1.360, 0.844), (0.505, 1.360, 0.828)],
    ]
    for i in range(len(rw_rings) - 1):
        add_loft(glass_bm, rw_rings[i], rw_rings[i + 1])
    rw_seal_up = [(-0.515, 1.350, 0.838), (0.0, 1.350, 0.854), (0.515, 1.350, 0.838)]
    rw_seal_dn = [(-0.515, 1.380, 0.820), (0.0, 1.380, 0.836), (0.515, 1.380, 0.820)]
    add_loft(trim_bm, rw_seal_up, rw_seal_dn)
    add_box(trim_bm, bmesh_mod, 0.34, 0.016, 0.014, cx=-0.12, cy=1.34, cz=0.850, rot_z=math.radians(8))

    for sign in (1.0, -1.0):
        # Smooth A-pillar bridging hood cowl cleanly into arched roof header
        add_quad(
            paint_bm,
            [
                (sign * 0.555, -0.795, 0.720),
                (sign * 0.630, -0.775, 0.718),
                (sign * 0.515, -0.300, 1.116),
                (sign * 0.490, -0.300, 1.124),
            ],
            reverse=(sign < 0),
        )
        # Smooth 3-segment curved Roof Cantrail matching the 4-station roof dome
        cant_top = [
            (sign * 0.515, -0.300, 1.116),
            (sign * 0.520, -0.040, 1.152),
            (sign * 0.510,  0.210, 1.142),
            (sign * 0.490,  0.440, 1.108),
        ]
        cant_bot = [
            (sign * 0.542, -0.300, 1.095),
            (sign * 0.552, -0.040, 1.128),
            (sign * 0.545,  0.210, 1.118),
            (sign * 0.526,  0.440, 1.084),
        ]
        for i in range(3):
            add_quad(paint_bm, [cant_top[i], cant_bot[i], cant_bot[i + 1], cant_top[i + 1]], reverse=(sign < 0))

        # Continuous Swept Fastback C-Pillar Sail tapering cleanly with almond quarter window (no boxy slab!)
        c_top_in = [
            (sign * 0.465, 0.440, 1.106),
            (sign * 0.475, 0.740, 1.018),
            (sign * 0.490, 1.050, 0.922),
            (sign * 0.505, 1.360, 0.828),
        ]
        c_top_out = [
            (sign * 0.526, 0.440, 1.084),
            (sign * 0.585, 0.740, 0.990),
            (sign * 0.655, 1.050, 0.888),
            (sign * 0.715, 1.360, 0.780),
        ]
        c_low_out = [
            (sign * 0.560, 0.440, 1.052),
            (sign * 0.675, 0.787, 0.768),
            (sign * 0.715, 1.060, 0.764),
            (sign * 0.740, 1.360, 0.760),
        ]
        for i in range(3):
            add_quad(paint_bm, [c_top_in[i], c_top_out[i], c_top_out[i + 1], c_top_in[i + 1]], reverse=(sign < 0))
            add_quad(paint_bm, [c_top_out[i], c_low_out[i], c_low_out[i + 1], c_top_out[i + 1]], reverse=(sign < 0))

        # True 911 Almond / Teardrop Side Glass (sweeps smoothly back to y=1.02 inside the flyline!)
        add_quad(
            glass_bm,
            [
                (sign * 0.630, -0.770, 0.730),
                (sign * 0.650,  0.080, 0.746),
                (sign * 0.545,  0.080, 1.116),
                (sign * 0.525, -0.280, 1.105),
            ],
            reverse=(sign < 0),
        )
        add_quad(
            glass_bm,
            [
                (sign * 0.650, 0.100, 0.746),
                (sign * 0.685, 0.780, 0.772),
                (sign * 0.695, 1.000, 0.780),
                (sign * 0.605, 0.740, 0.960),
                (sign * 0.535, 0.440, 1.084),
                (sign * 0.545, 0.100, 1.116),
            ],
            reverse=(sign < 0),
        )
        # Seal small wedge between C-pillar trailing edge, decklid, and rear haunch
        add_tri(
            paint_bm,
            [(sign * 0.715, 1.360, 0.780), (sign * 0.740, 1.360, 0.760), (sign * 0.745, 1.539, 0.766)],
            reverse=(sign > 0),
        )

        # Flush dark B-pillar & curved window sill belt trim
        add_box(trim_bm, bmesh_mod, 0.024, 0.036, 0.39, cx=sign * 0.602, cy=0.09, cz=0.930, rot_y=sign * -0.27)
        add_box(trim_bm, bmesh_mod, 0.024, 1.54, 0.020, cx=sign * 0.665, cy=0.05, cz=0.748, rot_z=sign * 0.03)

        # Classic 930 Flag mirrors
        add_box(trim_bm, bmesh_mod, 0.070, 0.030, 0.028, cx=sign * 0.72, cy=-0.56, cz=0.785)
        add_box(paint_bm, bmesh_mod, 0.118, 0.076, 0.064, cx=sign * 0.80, cy=-0.56, cz=0.810)
        add_box(trim_bm, bmesh_mod, 0.095, 0.014, 0.050, cx=sign * 0.80, cy=-0.520, cz=0.810)

    # ------------------------------------------------------------------
    # 5. WIDE REAR DECKLID, MUSCULAR WHALE-TAIL, 930 TAILLIGHTS & DUAL EXHAUST
    # ------------------------------------------------------------------
    deck_rings = [
        [(-0.740, 1.360, 0.760), (-0.505, 1.360, 0.828), (0.0, 1.360, 0.844), (0.505, 1.360, 0.828), (0.740, 1.360, 0.760)],
        [(-0.745, 1.539, 0.766), (-0.520, 1.539, 0.802), (0.0, 1.539, 0.814), (0.520, 1.539, 0.802), (0.745, 1.539, 0.766)],
        [(-0.740, 2.075, 0.728), (-0.520, 2.088, 0.734), (0.0, 2.094, 0.740), (0.520, 2.088, 0.734), (0.740, 2.075, 0.728)],
    ]
    for i in range(len(deck_rings) - 1):
        add_loft(paint_bm, deck_rings[i], deck_rings[i + 1])

    # Blend outer decklid bridge seamlessly to widebody haunch shoulder (x=0.74..0.885)
    for sign in (1.0, -1.0):
        add_quad(
            paint_bm,
            [
                (sign * 0.745, 1.533, 0.766),
                (sign * 0.740, 2.075, 0.728),
                (sign * 0.885, 2.075, 0.718),
                (sign * 0.892, 1.533, 0.752),
            ],
            reverse=(sign < 0),
        )

    # Bold Muscular 930 Turbo Whale-Tail Pedestal & Flared Wing Plane
    wt_front = [(-0.54, 1.42, 0.794), (0.54, 1.42, 0.794), (0.64, 1.54, 0.896), (-0.64, 1.54, 0.896)]
    wt_mid = [(-0.58, 1.77, 0.762), (0.58, 1.77, 0.762), (0.70, 1.81, 0.916), (-0.70, 1.81, 0.916)]
    wt_back = [(-0.64, 2.05, 0.730), (0.64, 2.05, 0.730), (0.75, 2.10, 0.930), (-0.75, 2.10, 0.930)]
    add_loft(paint_bm, wt_front, wt_mid)
    add_loft(paint_bm, wt_mid, wt_back)
    add_quad(paint_bm, [wt_front[3], wt_front[2], wt_mid[2], wt_mid[3]])
    add_quad(paint_bm, [wt_mid[3], wt_mid[2], wt_back[2], wt_back[3]])
    add_quad(paint_bm, [wt_back[0], wt_back[1], wt_back[2], wt_back[3]])

    # Continuous U-shaped polyurethane Whale-Tail rubber lip wrapping the wider wing
    lip_spine = [
        (-0.59, 1.46, 0.842, 0.35),
        (-0.64, 1.54, 0.902, 0.85),
        (-0.71, 1.81, 0.920, 1.02),
        (-0.76, 2.08, 0.938, 1.08),
        (-0.71, 2.155, 0.952, 1.08),
        (-0.36, 2.168, 0.960, 1.08),
        (0.00, 2.172, 0.962, 1.08),
        (0.36, 2.168, 0.960, 1.08),
        (0.71, 2.155, 0.952, 1.08),
        (0.76, 2.08, 0.938, 1.08),
        (0.71, 1.81, 0.920, 1.02),
        (0.64, 1.54, 0.902, 0.85),
        (0.59, 1.46, 0.842, 0.35),
    ]
    lip_rings = []
    for k, (lx, ly, lz, sc) in enumerate(lip_spine):
        if k == 0:
            dx, dy = lip_spine[1][0] - lx, lip_spine[1][1] - ly
        elif k == len(lip_spine) - 1:
            dx, dy = lx - lip_spine[k - 1][0], ly - lip_spine[k - 1][1]
        else:
            dx, dy = lip_spine[k + 1][0] - lip_spine[k - 1][0], lip_spine[k + 1][1] - lip_spine[k - 1][1]
        ln = max(1e-6, math.hypot(dx, dy))
        nx, ny = -dy / ln, dx / ln
        lip_rings.append([
            (lx - nx * 0.034 * sc, ly - ny * 0.034 * sc, lz - 0.015 * sc),
            (lx - nx * 0.024 * sc, ly - ny * 0.024 * sc, lz + 0.026 * sc),
            (lx + nx * 0.032 * sc, ly + ny * 0.032 * sc, lz + 0.030 * sc),
            (lx + nx * 0.046 * sc, ly + ny * 0.046 * sc, lz - 0.006 * sc),
            (lx + nx * 0.020 * sc, ly + ny * 0.020 * sc, lz - 0.026 * sc),
        ])
    for i in range(len(lip_rings) - 1):
        add_loft(trim_bm, lip_rings[i], lip_rings[i + 1], closed=True)
    for end_ring, rev in ((lip_rings[0], False), (lip_rings[-1], True)):
        vs = [trim_bm.verts.new(p) for p in (reversed(end_ring) if rev else end_ring)]
        trim_bm.faces.new(vs)

    # Recessed Whale-Tail intercooler grille + louvers + "turbo" rear emblem script
    add_box(trim_bm, bmesh_mod, 1.04, 0.42, 0.024, cx=0.0, cy=1.79, cz=0.912, rot_x=math.radians(3.5))
    for k in range(6):
        ly = 1.62 + k * 0.066
        add_box(gloss_bm, bmesh_mod, 0.98, 0.020, 0.018, cx=0.0, cy=ly, cz=0.922 + k * 0.002, rot_x=math.radians(14.0))
    add_box(trim_bm, bmesh_mod, 0.24, 0.020, 0.018, cx=0.0, cy=2.084, cz=0.714)
    add_box(chrome_bm, bmesh_mod, 0.20, 0.014, 0.010, cx=0.0, cy=2.090, cz=0.714)

    # Contoured Wide Rear Fascia Panel matching 0.905m rear quarters
    fascia_top = [(-0.885, 2.075, 0.718), (-0.54, 2.088, 0.732), (0.0, 2.094, 0.738), (0.54, 2.088, 0.732), (0.885, 2.075, 0.718)]
    fascia_bot = [(-0.905, 2.075, 0.485), (-0.54, 2.095, 0.485), (0.0, 2.104, 0.485), (0.54, 2.095, 0.485), (0.905, 2.075, 0.485)]
    add_loft(paint_bm, fascia_top, fascia_bot)

    # Iconic Wide 930 Turbo Rear Taillight Panel & "PORSCHE" Crimson Heckblende
    add_box(trim_bm, bmesh_mod, 0.94, 0.036, 0.124, cx=0.0, cy=2.092, cz=0.608)
    add_box(chrome_bm, bmesh_mod, 0.92, 0.034, 0.106, cx=0.0, cy=2.095, cz=0.608)
    add_box(reflector_bm, bmesh_mod, 0.89, 0.036, 0.094, cx=0.0, cy=2.098, cz=0.608)
    add_box(gloss_bm, bmesh_mod, 0.89, 0.038, 0.018, cx=0.0, cy=2.099, cz=0.608)
    for lx in (-0.21, -0.14, -0.07, 0.0, 0.07, 0.14, 0.21):
        add_box(chrome_bm, bmesh_mod, 0.038, 0.039, 0.008, cx=lx, cy=2.099, cz=0.608)

    for sign in (1.0, -1.0):
        add_box(trim_bm, bmesh_mod, 0.40, 0.038, 0.124, cx=sign * 0.662, cy=2.084, cz=0.608, rot_z=sign * -0.065)
        add_box(trim_bm, bmesh_mod, 0.018, 0.042, 0.120, cx=sign * 0.456, cy=2.095, cz=0.608)
        add_box(trim_bm, bmesh_mod, 0.012, 0.042, 0.056, cx=sign * 0.604, cy=2.088, cz=0.634)
        add_box(trim_bm, bmesh_mod, 0.37, 0.042, 0.010, cx=sign * 0.658, cy=2.086, cz=0.607, rot_z=sign * -0.065)

        add_box(tail_bm, bmesh_mod, 0.36, 0.038, 0.044, cx=sign * 0.656, cy=2.090, cz=0.581, rot_z=sign * -0.065)
        add_box(amber_bm, bmesh_mod, 0.22, 0.038, 0.042, cx=sign * 0.728, cy=2.084, cz=0.635, rot_z=sign * -0.065)
        add_box(chrome_bm, bmesh_mod, 0.130, 0.036, 0.044, cx=sign * 0.538, cy=2.093, cz=0.635, rot_z=sign * -0.055)
        add_box(rev_bm, bmesh_mod, 0.114, 0.038, 0.034, cx=sign * 0.538, cy=2.095, cz=0.635, rot_z=sign * -0.055)

    # Seamless continuous lofted Wide 930 Rear Impact Bumper hugging 0.945m widebody quarters cleanly
    bumper_stations = [
        (-0.945, 1.915, 1.915),
        (-0.915, 2.088, 2.015),
        (-0.640, 2.144, 2.055),
        (0.000,  2.156, 2.065),
        (0.640,  2.144, 2.055),
        (0.915,  2.088, 2.015),
        (0.945,  1.915, 1.915),
    ]
    b_rings = []
    for bx, by_out, by_in in bumper_stations:
        b_rings.append([
            (bx, by_in, 0.368),
            (bx, by_out, 0.368),
            (bx, by_out, 0.476),
            (bx, by_in, 0.476),
        ])
    for i in range(len(b_rings) - 1):
        add_loft(paint_bm, b_rings[i], b_rings[i + 1], closed=True)
    for end_ring, rev in ((b_rings[0], False), (b_rings[-1], True)):
        vs = [paint_bm.verts.new(p) for p in (reversed(end_ring) if rev else end_ring)]
        paint_bm.faces.new(vs)

    for sign in (1.0, -1.0):
        add_box(trim_bm, bmesh_mod, 0.024, 0.058, 0.094, cx=sign * 0.938, cy=1.905, cz=0.422, rot_z=sign * 0.14)
        add_box(trim_bm, bmesh_mod, 0.52, 0.028, 0.032, cx=sign * 0.585, cy=2.140, cz=0.422, rot_z=sign * -0.09)
        add_box(trim_bm, bmesh_mod, 0.072, 0.044, 0.114, cx=sign * 0.258, cy=2.144, cz=0.422)
        add_box(gloss_bm, bmesh_mod, 0.046, 0.040, 0.072, cx=sign * 0.258, cy=2.156, cz=0.422)
        add_box(rev_bm, bmesh_mod, 0.012, 0.018, 0.016, cx=sign * 0.220, cy=2.148, cz=0.440)

    # Recessed dark license pocket + crisp framed Euro plate
    add_box(gloss_bm, bmesh_mod, 0.415, 0.022, 0.102, cx=0.0, cy=2.148, cz=0.422)
    add_box(plate_bm, bmesh_mod, 0.390, 0.024, 0.086, cx=0.0, cy=2.150, cz=0.422)
    add_box(amber_bm, bmesh_mod, 0.038, 0.025, 0.086, cx=0.176, cy=2.150, cz=0.422)

    # Sculpted Rear Lower Apron, Heat-Shield Arch Trim, Diffuser Strakes & Dual-Side Twin Chrome Exhausts
    for sign in (1.0, -1.0):
        add_quad(
            paint_bm,
            [
                (sign * 0.68, 2.075, 0.368),
                (sign * 0.895, 2.075, 0.368),
                (sign * 0.870, 2.050, 0.245),
                (sign * 0.67, 2.045, 0.245),
            ],
            reverse=(sign < 0),
        )
        add_quad(
            paint_bm,
            [
                (sign * 0.895, 2.075, 0.368),
                (sign * 0.945, 1.810, 0.368),
                (sign * 0.945, 1.810, 0.215),
                (sign * 0.870, 2.050, 0.245),
            ],
            reverse=(sign < 0),
        )
        add_box(exhaust_bm, bmesh_mod, 0.21, 0.045, 0.018, cx=sign * 0.555, cy=2.084, cz=0.332)
        add_box(exhaust_bm, bmesh_mod, 0.018, 0.045, 0.086, cx=sign * 0.455, cy=2.084, cz=0.285)
        add_box(exhaust_bm, bmesh_mod, 0.018, 0.045, 0.086, cx=sign * 0.655, cy=2.084, cz=0.285)
        for tx_off, ty_off in ((-0.045, 0.008), (0.045, -0.008)):
            tx = sign * 0.555 + sign * tx_off
            ty = 2.087 + ty_off
            add_cyl(
                exhaust_bm, bmesh_mod, 12, 0.039, 0.041, 0.18,
                cx=tx, cy=ty, cz=0.272, rot_x=math.radians(90),
            )
            add_cyl(
                chrome_bm, bmesh_mod, 12, 0.042, 0.042, 0.034,
                cx=tx, cy=ty + 0.082, cz=0.272, rot_x=math.radians(90),
            )
            add_cyl(
                trim_bm, bmesh_mod, 12, 0.032, 0.032, 0.044,
                cx=tx, cy=ty + 0.084, cz=0.272, rot_x=math.radians(90),
            )
        for fx in (0.14, 0.34):
            add_box(gloss_bm, bmesh_mod, 0.022, 0.16, 0.072, cx=sign * fx, cy=2.018, cz=0.246)

    add_box(trim_bm, bmesh_mod, 1.38, 0.18, 0.118, cx=0.0, cy=1.998, cz=0.312)
    add_box(trim_bm, bmesh_mod, 0.82, 0.18, 0.035, cx=0.0, cy=2.008, cz=0.236)
    add_cyl(exhaust_bm, bmesh_mod, 10, 0.056, 0.056, 0.76, cx=0.0, cy=1.998, cz=0.276, rot_y=math.radians(90))

    # ------------------------------------------------------------------
    # 6. FLOORPAN, WATERTIGHT HALF-ARCH WHEEL WELLS & DARK INTERIOR
    # ------------------------------------------------------------------
    add_box(trim_bm, bmesh_mod, 1.36, 2.00, 0.04, cx=0.0, cy=0.0, cz=0.185)
    add_box(trim_bm, bmesh_mod, 0.90, 0.90, 0.04, cx=0.0, cy=WHEEL_FRONT_Y, cz=0.200)
    add_box(trim_bm, bmesh_mod, 0.90, 0.90, 0.04, cx=0.0, cy=WHEEL_REAR_Y, cz=0.200)

    for wy, wr, inner_x, outer_x in (
        (WHEEL_FRONT_Y, ARCH_RADIUS_F, 0.565, 0.825),
        (WHEEL_REAR_Y, ARCH_RADIUS_R, 0.585, 0.890),
    ):
        for sign in (1.0, -1.0):
            add_box(trim_bm, bmesh_mod, 0.03, wr * 1.75, wr * 0.82, cx=sign * inner_x, cy=wy, cz=0.35)
            ww_in, ww_out = [], []
            for deg in (0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180):
                rad = math.radians(deg)
                ay = wy - math.cos(rad) * wr
                az_out = WHEEL_RADIUS_F + math.sin(rad) * wr
                az_in = WHEEL_RADIUS_F + math.sin(rad) * (wr - 0.036)
                if deg in (0, 180):
                    az_out = 0.195
                    az_in = 0.195
                ww_in.append((sign * inner_x, ay, az_in))
                ww_out.append((sign * outer_x, ay, az_out))
            add_loft(trim_bm, ww_in, ww_out, flip=(sign > 0))

    # Interior silhouette
    add_box(interior_bm, bmesh_mod, 1.14, 0.34, 0.24, cx=0.0, cy=-0.56, cz=0.65)
    add_cyl(
        interior_bm, bmesh_mod, 10, 0.160, 0.160, 0.030,
        cx=0.32, cy=-0.40, cz=0.76, rot_x=math.radians(72),
    )
    for sign in (1.0, -1.0):
        add_box(interior_bm, bmesh_mod, 0.42, 0.44, 0.14, cx=sign * 0.32, cy=-0.02, cz=0.35)
        add_box(interior_bm, bmesh_mod, 0.40, 0.12, 0.54, cx=sign * 0.32, cy=0.18, cz=0.60, rot_x=math.radians(-16))
    add_box(interior_bm, bmesh_mod, 1.00, 0.45, 0.08, cx=0.0, cy=0.70, cz=0.63)

    link_mesh(bpy_mod, bmesh_mod, "Porsche_BodyPaint", paint_bm, mats["paint"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "Porsche_TrimBlack", trim_bm, mats["plastics"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "Porsche_GlossTrim", gloss_bm, mats["gloss_black"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "Porsche_ChromeTrim", chrome_bm, mats["chrome"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "Porsche_Glass", glass_bm, mats["glass"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "HeadlightLamps", head_bm, mats["headlight"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "TaillightLamps", tail_bm, mats["taillight"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "RearReflectorBar", reflector_bm, mats["reflector"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "RearReverseLamps", rev_bm, mats["reverse"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "AmberMarkerLamps", amber_bm, mats["amber"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "LicensePlate", plate_bm, mats["plate"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "ExhaustPipe", exhaust_bm, mats["exhaust"], parent=body_group)
    link_mesh(bpy_mod, bmesh_mod, "InteriorSilhouette", interior_bm, mats["interior"], parent=body_group)


def create_fuchs_lowpoly_wheel(bpy_mod, bmesh_mod, name: str, mats, parent_node, radius: float, width: float, is_left: bool):
    """
    Creates a muscular 14-segment low-poly deep-dish Porsche Fuchs 5-petal wheel
    with gleaming machined aluminum barrel dish + black/silver dual-tone spokes.
    """
    wheel_spin = create_empty(bpy_mod, name, (0.0, 0.0, 0.0), parent_node)
    sign = 1.0 if is_left else -1.0
    hw = width * 0.5
    segs = 14

    tire_bm = bmesh_mod.new()
    r_rim = radius * 0.72
    r_sh = radius * 0.95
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

    # Gleaming deep mirror-machined outer dish barrel + bright rim lip
    lip_bm = bmesh_mod.new()
    r_inner = r_rim * 0.78
    lip_prof = [
        (r_rim + 0.012, sign * (hw * 0.96)),
        (r_rim - 0.018, sign * (hw * 0.96)),
        (r_inner, sign * (hw * 0.24)),
        (r_inner, -sign * (hw * 0.72)),
        (r_rim + 0.006, -sign * (hw * 0.82)),
        (r_rim - 0.006, -sign * (hw * 0.82)),
        (r_inner - 0.016, -sign * (hw * 0.70)),
        (r_inner - 0.016, sign * (hw * 0.24)),
    ]
    lip_rings = []
    for r, x in lip_prof:
        ring = []
        for s in range(segs):
            ang = (2.0 * math.pi * s) / segs
            ring.append((x, math.sin(ang) * r, math.cos(ang) * r))
        lip_rings.append(ring)
    for i in range(len(lip_rings)):
        j = (i + 1) % len(lip_rings)
        add_loft(lip_bm, lip_rings[i], lip_rings[j], closed=True, flip=(not is_left))

    # Machined silver Fuchs outer petal highlights + crisp center cap ring
    hub_x = sign * (hw * 0.34)
    add_cyl(
        lip_bm, bmesh_mod, 10, 0.052, 0.052, 0.044,
        cx=hub_x + sign * 0.018, cy=0.0, cz=0.0, rot_y=math.radians(90),
    )
    spoke_len = r_inner - 0.042
    for k in range(5):
        ang = (k * 72.0 * math.pi) / 180.0
        r_mid = 0.044 + spoke_len * 0.56
        ym = math.cos(ang) * r_mid
        zm = math.sin(ang) * r_mid
        add_box(
            lip_bm, bmesh_mod, 0.022, 0.046, spoke_len * 0.96,
            cx=hub_x + sign * 0.028, cy=ym, cz=zm,
            rot_x=ang - math.pi * 0.5, rot_y=sign * -0.15,
        )
    link_mesh(bpy_mod, bmesh_mod, name + "_FuchsLip", lip_bm, mats["rim_lip"], parent=wheel_spin)

    # Anodized black sculpted 5-petal Fuchs backing arms + recessed dark bowl
    star_bm = bmesh_mod.new()
    add_cyl(
        star_bm, bmesh_mod, 10, 0.068, 0.070, 0.054,
        cx=hub_x + sign * 0.004, cy=0.0, cz=0.0, rot_y=math.radians(90),
    )
    add_cyl(
        star_bm, bmesh_mod, 14, r_inner * 0.98, r_inner * 0.98, 0.018,
        cx=hub_x - sign * 0.014, cy=0.0, cz=0.0, rot_y=math.radians(90),
    )
    for k in range(5):
        ang = (k * 72.0 * math.pi) / 180.0
        r_mid = 0.044 + spoke_len * 0.54
        ym = math.cos(ang) * r_mid
        zm = math.sin(ang) * r_mid
        add_box(
            star_bm, bmesh_mod, 0.036, 0.078, spoke_len * 1.04,
            cx=hub_x + sign * 0.012, cy=ym, cz=zm,
            rot_x=ang - math.pi * 0.5, rot_y=sign * -0.14,
        )
    link_mesh(bpy_mod, bmesh_mod, name + "_FuchsStar", star_bm, mats["gloss_black"], parent=wheel_spin)

    rot_bm = bmesh_mod.new()
    add_cyl(
        rot_bm, bmesh_mod, 12, radius * 0.48, radius * 0.48, 0.022,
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
        add_box(arm_bm, bmesh_mod, 0.30, 0.12, 0.024, cx=-sign * 0.18, cy=0.0, cz=-0.08)
        add_cyl(arm_bm, bmesh_mod, 6, 0.024, 0.024, 0.34, cx=-sign * 0.12, cy=0.0, cz=0.16, rot_y=sign * -0.16)
        link_mesh(bpy_mod, bmesh_mod, f"ControlArm_{tag}", arm_bm, mats["plastics"], parent=susp)

        knuckle = create_empty(bpy_mod, f"SteerKnuckle_{tag}", (0.0, 0.0, 0.0), susp)
        cal_bm = bmesh_mod.new()
        add_box(cal_bm, bmesh_mod, 0.052, 0.082, 0.122, cx=-sign * 0.02, cy=0.105, cz=0.02, rot_x=math.radians(12))
        link_mesh(bpy_mod, bmesh_mod, f"BrakeCaliper_{tag}", cal_bm, mats["caliper"], parent=knuckle)

        create_fuchs_lowpoly_wheel(
            bpy_mod, bmesh_mod, f"Wheel_{tag}", mats, knuckle,
            radius=WHEEL_RADIUS_F, width=WHEEL_WIDTH_F, is_left=(sign > 0),
        )

    for tag, sign in (("RL", 1.0), ("RR", -1.0)):
        susp = create_empty(
            bpy_mod, f"Suspension_{tag}", (sign * WHEEL_TRACK_REAR, WHEEL_REAR_Y, WHEEL_RADIUS_R), susp_group
        )
        arm_bm = bmesh_mod.new()
        add_box(arm_bm, bmesh_mod, 0.30, 0.14, 0.028, cx=-sign * 0.18, cy=0.0, cz=-0.06)
        link_mesh(bpy_mod, bmesh_mod, f"ControlArm_{tag}", arm_bm, mats["plastics"], parent=susp)

        cal_bm = bmesh_mod.new()
        add_box(cal_bm, bmesh_mod, 0.052, 0.082, 0.122, cx=-sign * 0.02, cy=-0.105, cz=0.02, rot_x=math.radians(-12))
        link_mesh(bpy_mod, bmesh_mod, f"BrakeCaliper_{tag}", cal_bm, mats["caliper"], parent=susp)

        create_fuchs_lowpoly_wheel(
            bpy_mod, bmesh_mod, f"Wheel_{tag}", mats, susp,
            radius=WHEEL_RADIUS_R, width=WHEEL_WIDTH_R, is_left=(sign > 0),
        )


def build_lowpoly_porsche_glb(out_path: str = OUT_GLB_PATH) -> None:
    bpy_mod, bmesh_mod, created_objects, created_materials = _setup_headless_bpy()

    mats = {
        "paint": make_mat(bpy_mod, "CarPaint_PorscheSilver", base_color=(0.755, 0.785, 0.830), metallic=0.24, roughness=0.26),
        "plastics": make_mat(bpy_mod, "Trim_DarkAnodized", base_color=(0.036, 0.039, 0.046), metallic=0.04, roughness=0.78),
        "gloss_black": make_mat(bpy_mod, "Trim_GlossBlack", base_color=(0.012, 0.014, 0.018), metallic=0.22, roughness=0.18),
        "chrome": make_mat(bpy_mod, "Chrome_Mirror", base_color=(0.86, 0.89, 0.93), metallic=0.92, roughness=0.14),
        "glass": make_mat(bpy_mod, "Cabin_Glass_Smoked", base_color=(0.015, 0.020, 0.028), metallic=0.10, roughness=0.08, alpha=0.80),
        "headlight": make_mat(bpy_mod, "Lamp_Headlight_930", base_color=(0.98, 0.95, 0.86), metallic=0.10, roughness=0.12, emission=(1.0, 0.94, 0.82), emission_strength=0.95),
        "taillight": make_mat(bpy_mod, "Lamp_Taillight_930", base_color=(0.55, 0.03, 0.02), metallic=0.08, roughness=0.22, emission=(0.85, 0.08, 0.02), emission_strength=0.9),
        "reflector": make_mat(bpy_mod, "Trim_RedReflector", base_color=(0.38, 0.02, 0.015), metallic=0.12, roughness=0.20, emission=(0.24, 0.015, 0.008), emission_strength=0.35),
        "reverse": make_mat(bpy_mod, "Lamp_WhiteReverse", base_color=(0.92, 0.94, 0.96), metallic=0.05, roughness=0.25),
        "amber": make_mat(bpy_mod, "Lamp_AmberMarker", base_color=(0.90, 0.44, 0.03), metallic=0.08, roughness=0.25, emission=(0.75, 0.34, 0.02), emission_strength=0.45),
        "plate": make_mat(bpy_mod, "Plate_White", base_color=(0.88, 0.89, 0.90), metallic=0.02, roughness=0.55),
        "exhaust": make_mat(bpy_mod, "Exhaust_HeatSteel", base_color=(0.58, 0.54, 0.50), metallic=0.88, roughness=0.26),
        "interior": make_mat(bpy_mod, "Interior_Vinyl", base_color=(0.035, 0.038, 0.045), metallic=0.02, roughness=0.82),
        "tire": make_mat(bpy_mod, "Tire_Rubber", base_color=(0.032, 0.035, 0.042), metallic=0.0, roughness=0.85),
        "rim": make_mat(bpy_mod, "Wheel_PorscheGunmetal", base_color=(0.10, 0.11, 0.14), metallic=0.55, roughness=0.32),
        "rim_lip": make_mat(bpy_mod, "Wheel_MachinedLip", base_color=(0.90, 0.92, 0.96), metallic=0.58, roughness=0.24),
        "rotor": make_mat(bpy_mod, "Brake_RotorSteel", base_color=(0.55, 0.58, 0.62), metallic=0.88, roughness=0.28),
        "caliper": make_mat(bpy_mod, "Brake_CaliperRed", base_color=(0.78, 0.06, 0.04), metallic=0.30, roughness=0.28),
    }

    root = create_empty(bpy_mod, "Porsche_930_Turbo_Root", (0.0, 0.0, 0.0))
    body_group = create_empty(bpy_mod, "BodyShell", (0.0, 0.0, 0.0), root)
    build_body_shell(bpy_mod, bmesh_mod, mats, body_group)
    build_suspension_and_wheels(bpy_mod, bmesh_mod, mats, root)

    total_verts = sum(len(o.data.vertices) for o in created_objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in created_objects if o.type == "MESH")
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    base.export_glb_scene(created_objects, created_materials, os.path.abspath(out_path))
    print(f"PORSCHE_LOWPOLY_GLB_OK path={out_path} verts={total_verts} polys={total_polys} bytes={os.path.getsize(out_path)}")


if __name__ == "__main__":
    build_lowpoly_porsche_glb()
