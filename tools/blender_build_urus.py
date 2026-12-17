#!/usr/bin/env python3
"""Deterministic Blender builder v2 for the black Lamborghini Urus.

Run headless (from the repo root):
    /home/wesley/blender_install/blender -b -P tools/blender_build_urus.py

Coordinate convention (unchanged from v1 / build_i30_hothatch.py):
    Blender: +X = car LEFT, -Y = car FRONT, +Z = up, origin on the ground
    between the axles.  glTF export (y-up): Blender (x, y, z) -> (x, z, -y)
    => Babylon +Z = forward.

Outputs:
    public/models/lamborghini_urus.glb
    public/models/lamborghini_urus.blend

The body is a parametric loft: every station y computes a 38-point closed
cross section (underside -> sill cladding -> sculpted side with a rising
shoulder crease -> tumblehome / DLO -> roof or hood crown with two wedge
ribs).  Wheel arches are real cut-outs of that loft; glazing and pillars are
material regions of the same skin, so the silhouette stays fluent.
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix

# ---------------------------------------------------------------------------
# Global proportions (metres) - Lamborghini Urus
# ---------------------------------------------------------------------------
Y0 = -2.560            # nose
Y1 = 2.560             # tail
AXF, AXR = -1.500, 1.500
WR = 0.390             # wheel radius (22" wheel + tyre)
TRACK = 0.845          # half track (wheel centre x)
TIRE_WF, TIRE_WR = 0.300, 0.330
ARCH_RY = 0.448        # arch half length in y
ARCH_TOP = 0.834       # arch crest height
ARCH_N = 2.5           # superellipse exponent (squared-off Urus arch)
XW = 0.600             # inner wheel-well wall |x|
RIM_R = 0.283          # 22" bead seat radius

DOOR_Y0, DOOR_Y1 = -0.700, 0.240
HINGE_L = Vector((0.965, DOOR_Y0, 0.980))
HINGE_R = Vector((-0.965, DOOR_Y0, 0.980))

# ---------------------------------------------------------------------------
# Profile control curves  (y -> value), Catmull-Rom knots
# ---------------------------------------------------------------------------
K_W = [  # half width at the shoulder (max body width)
    (-2.560, 0.868), (-2.480, 0.888), (-2.360, 0.906), (-2.180, 0.928),
    (-1.980, 0.955), (-1.820, 0.984), (-1.680, 1.000), (-1.520, 1.005),
    (-1.360, 0.999), (-1.160, 0.984), (-0.960, 0.972), (-0.720, 0.969),
    (-0.360, 0.973), (0.040, 0.979), (0.440, 0.988), (0.840, 0.998),
    (1.160, 1.007), (1.380, 1.011), (1.560, 1.009), (1.760, 0.999),
    (1.960, 0.981), (2.160, 0.958), (2.340, 0.935), (2.460, 0.910),
    (2.530, 0.884), (2.560, 0.855),
]
K_ZB = [  # beltline / shoulder crest height (high waist, Urus proportion)
    (-2.560, 0.978), (-2.460, 1.000), (-2.280, 1.014), (-2.000, 1.022),
    (-1.700, 1.026), (-1.480, 1.030), (-1.180, 1.038), (-0.880, 1.050),
    (-0.680, 1.086), (-0.380, 1.106), (0.020, 1.124), (0.420, 1.148),
    (0.820, 1.176), (1.160, 1.206), (1.460, 1.230), (1.700, 1.240),
    (1.900, 1.236), (2.100, 1.222), (2.300, 1.196), (2.440, 1.162),
    (2.530, 1.118), (2.560, 1.070),
]
K_ZT = [  # centre line: hood, windscreen, roof, rear glass, tailgate lip
    (-2.560, 1.048), (-2.420, 1.074), (-2.200, 1.098), (-1.900, 1.128),
    (-1.600, 1.160), (-1.300, 1.188), (-1.040, 1.208), (-0.900, 1.218),
    (-0.820, 1.290), (-0.680, 1.420), (-0.520, 1.525), (-0.360, 1.590),
    (-0.200, 1.622), (-0.040, 1.638), (0.100, 1.644), (0.360, 1.646),
    (0.700, 1.640), (1.020, 1.624), (1.300, 1.596), (1.560, 1.562),
    (1.780, 1.534), (1.880, 1.498), (2.000, 1.452), (2.140, 1.404),
    (2.280, 1.360), (2.400, 1.318), (2.480, 1.286), (2.535, 1.262),
    (2.552, 1.215), (2.560, 1.130),
]
K_XE = [  # half width of the top surface edge (hood edge / roof rail)
    (-2.560, 0.775), (-2.300, 0.850), (-2.000, 0.888), (-1.500, 0.910),
    (-1.000, 0.898), (-0.900, 0.875), (-0.780, 0.790), (-0.500, 0.735),
    (-0.200, 0.712), (0.100, 0.706), (0.500, 0.703), (0.900, 0.694),
    (1.200, 0.680), (1.500, 0.658), (1.780, 0.628), (1.950, 0.632),
    (2.150, 0.672), (2.350, 0.730), (2.500, 0.775), (2.560, 0.755),
]
K_ZE = [  # height of that edge (hood edge -> A pillar -> roof rail -> D pillar)
    (-2.560, 0.995), (-2.400, 1.012), (-2.200, 1.026), (-1.900, 1.055),
    (-1.600, 1.087), (-1.300, 1.115), (-1.050, 1.135), (-0.920, 1.148),
    (-0.860, 1.205), (-0.780, 1.305), (-0.680, 1.410), (-0.550, 1.490),
    (-0.400, 1.535), (-0.240, 1.565), (-0.080, 1.583), (0.100, 1.606),
    (0.400, 1.612), (0.800, 1.606), (1.140, 1.582), (1.460, 1.548),
    (1.760, 1.516), (1.900, 1.486), (2.040, 1.418), (2.180, 1.360),
    (2.320, 1.310), (2.440, 1.262), (2.530, 1.215), (2.560, 1.125),
]
K_ZC = [  # rising side character crease
    (-2.560, 0.640), (-1.900, 0.620), (-1.200, 0.600), (-0.700, 0.610),
    (-0.100, 0.660), (0.500, 0.710), (1.100, 0.760), (1.700, 0.810),
    (2.200, 0.850), (2.560, 0.880),
]
K_FLOOR = [  # underside centre height
    (-2.560, 0.320), (-2.200, 0.262), (-1.200, 0.218), (0.000, 0.212),
    (1.200, 0.218), (2.000, 0.262), (2.560, 0.360),
]
K_SILL = [  # side skin lower edge (rocker line)
    (-2.560, 0.345), (-2.480, 0.316), (-2.300, 0.300), (-1.950, 0.295),
    (-1.000, 0.285), (1.000, 0.285), (1.950, 0.300), (2.300, 0.335),
    (2.450, 0.360), (2.560, 0.400),
]
K_GLASSTIP = [  # upper edge of the side glass (coupe taper at the C pillar)
    (1.250, 1.530), (1.430, 1.452), (1.580, 1.366), (1.700, 1.300),
    (1.800, 1.252), (1.860, 1.240),
]
K_RIDGE = [  # hood wedge ribs strength
    (-2.560, 1.0), (-1.000, 1.0), (-0.920, 0.0),
]

MATS = ["paint", "glass", "gloss", "matte"]
MI = {"paint": 0, "glass": 1, "gloss": 2, "matte": 3}
K_UNDER, K_SIDE, K_GREEN, K_TOP = 0, 1, 2, 3


def sm(y, keys):
    """C1 Catmull-Rom (Hermite) interpolation through (y, v) knots."""
    if y <= keys[0][0]:
        return keys[0][1]
    if y >= keys[-1][0]:
        return keys[-1][1]
    n = len(keys)
    for i in range(n - 1):
        y0, v0 = keys[i]
        y1, v1 = keys[i + 1]
        if y0 <= y <= y1:
            h = y1 - y0
            t = (y - y0) / h

            def tan(j):
                if j == 0:
                    return (keys[1][1] - keys[0][1]) / (keys[1][0] - keys[0][0])
                if j == n - 1:
                    return (keys[-1][1] - keys[-2][1]) / (keys[-1][0] - keys[-2][0])
                return (keys[j + 1][1] - keys[j - 1][1]) / (keys[j + 1][0] - keys[j - 1][0])

            m0 = tan(i) * h
            m1 = tan(i + 1) * h
            t2, t3 = t * t, t * t * t
            return ((2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * m0 +
                    (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * m1)
    return keys[-1][1]


def clamp(v, a, b):
    return a if v < a else (b if v > b else v)


def lerp(a, b, t):
    return a + (b - a) * t


# ---------------------------------------------------------------------------
# Wheel arches & body section functions
# ---------------------------------------------------------------------------
def arch_z(y):
    """Arch cut-out height at station y (0 outside an arch)."""
    best = 0.0
    for ya in (AXF, AXR):
        t = abs(y - ya) / ARCH_RY
        if t < 1.0:
            f = (1.0 - t ** ARCH_N) ** (1.0 / ARCH_N)
            if f > 0.0:
                best = max(best, sm(y, K_SILL) + (ARCH_TOP - sm(y, K_SILL)) * f)
    return best


def side_low(y):
    return max(sm(y, K_SILL), arch_z(y))


def side_x_at(y, z):
    """Outer half width of the sculpted side skin at (y, z), z in [zlow, zb]."""
    w = sm(y, K_W)
    zb = sm(y, K_ZB)
    zl = side_low(y)
    zsh = zb - 0.085
    zc = clamp(sm(y, K_ZC), zl + 0.09, zb - 0.12)
    z1 = min(zl + 0.070, zc - 0.02)
    keys = [
        (zl, w - 0.090),
        (z1, w - 0.082),
        (max(z1 + 0.02, zc - 0.150), w - 0.038),
        (zc, w),
        (min(zc + 0.070, zb - 0.03), w - 0.034),
        (max(zc + 0.09, zsh - 0.02), w + 0.004),
        (zb, w - 0.046),
    ]
    if z <= keys[0][0]:
        return keys[0][1]
    for i in range(len(keys) - 1):
        z0, x0 = keys[i]
        z1k, x1 = keys[i + 1]
        if z1k > z0 and z0 <= z <= z1k:
            return lerp(x0, x1, (z - z0) / (z1k - z0))
    return keys[-1][1]


def tumble_x(y, z, xb=None):
    """Half width on the tumblehome chain (zb..ze) at station y."""
    zb = sm(y, K_ZB)
    ze = max(sm(y, K_ZE), zb + 0.006)
    w = sm(y, K_W)
    xe = min(sm(y, K_XE), w - 0.040)
    if xb is None:
        xb = side_x_at(y, zb)
    t = clamp((z - zb) / max(1e-4, ze - zb), 0.0, 1.0)
    return lerp(xb, xe, t) + 0.009 * math.sin(math.pi * t)


def glass_top(y, zb, ze):
    """Top z of the side daylight opening at station y."""
    base = ze - 0.050
    if y < 1.25:
        return base
    return min(base, sm(y, K_GLASSTIP))


def half_ring(y):
    """20 (x, z, kind) points of the +X half section, bottom centre -> top centre."""
    w = sm(y, K_W)
    zb = sm(y, K_ZB)
    zt = sm(y, K_ZT)
    zl = side_low(y)
    zf = sm(y, K_FLOOR)
    xe = min(sm(y, K_XE), w - 0.040)
    ze = max(sm(y, K_ZE), zb + 0.006)

    pts = []
    # underside + inner wheel-well wall + arch soffit
    pts.append((0.0, zf, K_UNDER))
    pts.append((0.30, zf, K_UNDER))
    pts.append((XW, zf, K_UNDER))
    pts.append((XW, zl, K_UNDER))

    # sculpted side: 9 points, index 4 sits on the crease
    span = max(1e-4, zb - zl)
    zc = clamp(sm(y, K_ZC), zl + 0.09, zb - 0.12)
    uc = clamp((zc - zl) / span, 0.26, 0.80)
    us = [0.0, 0.20 * uc, 0.45 * uc, 0.72 * uc, uc] + \
         [uc + d * (1.0 - uc) for d in (0.15, 0.40, 0.72, 1.0)]
    for u in us:
        z = zl + u * span
        pts.append((side_x_at(y, z), z, K_SIDE))

    # greenhouse / tumblehome: B -> b1 -> b2 -> E
    xb = pts[-1][0]
    zgt = clamp(glass_top(y, zb, ze), zb + 0.004, ze)
    dz = max(1e-4, ze - zb)
    t2 = (zgt - zb) / dz
    for t in (0.5 * t2, t2):
        tt = clamp(t, 0.0, 1.0)
        x = lerp(xb, xe, tt) + 0.009 * math.sin(math.pi * tt)
        z = zb + dz * tt
        pts.append((x, z, K_GREEN))
    pts.append((xe, ze, K_GREEN))

    # top chain: E -> T1 -> T2 -> T3 -> centre
    hr = sm(y, K_RIDGE)
    for t, dzr in ((0.84, -0.003), (0.60, 0.022), (0.32, -0.008)):
        z = zt - (zt - ze) * (t ** 2.0) + hr * dzr
        pts.append((t * xe, z, K_TOP))
    pts.append((0.0, zt, K_TOP))
    return pts


def full_ring(y):
    """38 ring points (x, z, kind) around the section."""
    h = half_ring(y)
    ring = list(h)
    for x, z, k in reversed(h[1:-1]):
        ring.append((-x, z, k))
    return ring


def ring_at_height(y, z):
    """Outer half width of the whole section (any chain) at height z."""
    h = half_ring(y)
    best = 0.0
    for i in range(3, len(h) - 1):
        x0, z0, _ = h[i]
        x1, z1, _ = h[i + 1]
        if abs(z1 - z0) > 1e-6 and (z0 - z) * (z1 - z) <= 0:
            best = max(best, lerp(x0, x1, (z - z0) / (z1 - z0)))
    return best


def shell_x(y, z):
    """Outer half width of the finished shell at (y, z) for detail placement."""
    return ring_at_height(y, z)


def dlo_front(z):
    """Slanted A-pillar boundary: side glass exists for y > dlo_front(z)."""
    return -0.885 + (z - 1.05) * 1.42


def face_mat(y, z, k0, k1):
    """Material key for a loft face from its mid station/height and vertex kinds."""
    if k0 == K_UNDER or k1 == K_UNDER:
        return "matte"
    if k0 == K_SIDE and k1 == K_SIDE:
        if z < side_low(y) + 0.068:
            return "matte"
        return "paint"
    if k0 == K_GREEN or k1 == K_GREEN:
        zb = sm(y, K_ZB)
        ze = max(sm(y, K_ZE), zb + 0.006)
        zgt = glass_top(y, zb, ze)
        if k0 == K_GREEN and k1 == K_TOP:
            # band E -> T1 : windscreen edge strip
            if -0.880 <= y <= -0.120:
                return "gloss"
            return "paint"
        if 0.185 <= y <= 0.300:
            return "gloss"                      # B pillar
        if dlo_front(z) < y < 1.850 and z < zgt - 0.002 and (ze - zb) > 0.10:
            return "glass"
        return "gloss"                          # window surround / pillars
    # top chain
    if -0.880 <= y <= -0.130:
        return "glass"                          # windscreen
    if 1.880 <= y <= 2.400:
        return "glass"                          # rear screen
    return "paint"


# ---------------------------------------------------------------------------
# Blender helpers
# ---------------------------------------------------------------------------
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_color, metallic=0.0, roughness=0.5, clearcoat=0.0,
                  clearcoat_roughness=0.05, emission=None, emission_strength=0.0,
                  alpha=1.0, double_sided=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    try:
        mat.use_backface_culling = not double_sided
    except Exception:
        pass
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if clearcoat > 0.0:
        for ck in ("Coat Weight", "Clearcoat"):
            if ck in bsdf.inputs:
                bsdf.inputs[ck].default_value = clearcoat
                break
        for ck in ("Coat Roughness", "Clearcoat Roughness"):
            if ck in bsdf.inputs:
                bsdf.inputs[ck].default_value = clearcoat_roughness
                break
    if emission is not None:
        for ek in ("Emission Color", "Emission"):
            if ek in bsdf.inputs:
                bsdf.inputs[ek].default_value = (*emission, 1.0)
                break
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        try:
            mat.blend_method = "BLEND"
        except Exception:
            pass
        try:
            mat.surface_render_method = "BLENDED"
        except Exception:
            pass
    return mat


def create_materials():
    m = {}
    m["paint"] = make_material("CarPaint_UrusNero", (0.0030, 0.0034, 0.0048), metallic=0.72,
                               roughness=0.10, clearcoat=1.0, clearcoat_roughness=0.03,
                               double_sided=True)
    m["gloss"] = make_material("Trim_GlossBlack", (0.0056, 0.0065, 0.0086), metallic=0.22,
                               roughness=0.14, clearcoat=0.85, clearcoat_roughness=0.08,
                               double_sided=True)
    m["matte"] = make_material("TailPanel_MatteBlack", (0.016, 0.017, 0.020), metallic=0.0,
                               roughness=0.78, double_sided=True)
    m["darkano"] = make_material("Trim_DarkAnodized", (0.02, 0.022, 0.026), metallic=0.3, roughness=0.5)
    m["glass"] = make_material("Cabin_Glass_Smoked", (0.0060, 0.0072, 0.0105), metallic=0.85,
                               roughness=0.035, clearcoat=1.0, clearcoat_roughness=0.02, alpha=0.93,
                               double_sided=True)
    m["tire"] = make_material("Tire_Rubber", (0.012, 0.012, 0.013), metallic=0.0, roughness=0.86)
    m["rim_dark"] = make_material("Wheel_DarkPocket", (0.0066, 0.0080, 0.0144), metallic=0.62,
                                  roughness=0.24, clearcoat=0.3, clearcoat_roughness=0.1)
    m["rim_lip"] = make_material("Wheel_MachinedLip", (0.75, 0.78, 0.82), metallic=0.95, roughness=0.12)
    m["rotor"] = make_material("Brake_RotorSteel", (0.30, 0.32, 0.35), metallic=0.9, roughness=0.28)
    m["caliper"] = make_material("Brake_CaliperRed", (0.55, 0.012, 0.010), metallic=0.3, roughness=0.26)
    m["chrome"] = make_material("Chrome_Mirror", (0.80, 0.82, 0.85), metallic=0.95, roughness=0.10,
                                double_sided=True)
    m["headlight"] = make_material("Lamp_Headlight", (0.30, 0.30, 0.29), metallic=0.30, roughness=0.06,
                                   emission=(1.0, 0.95, 0.86), emission_strength=0.35, double_sided=True)
    m["taillight"] = make_material("Lamp_Taillight", (0.16, 0.006, 0.003), metallic=0.0, roughness=0.10,
                                   emission=(0.85, 0.03, 0.01), emission_strength=0.9, double_sided=True)
    m["reverse"] = make_material("Lamp_WhiteReverse", (0.88, 0.90, 0.95), metallic=0.0, roughness=0.15,
                                 emission=(0.92, 0.96, 1.0), emission_strength=2.2, double_sided=True)
    m["plate"] = make_material("Plate_White", (0.82, 0.82, 0.80), metallic=0.0, roughness=0.5,
                               double_sided=True)
    m["exhaust"] = make_material("Exhaust_HeatSteel", (0.25, 0.25, 0.27), metallic=0.85, roughness=0.32,
                                 double_sided=True)
    m["chassis"] = make_material("Chassis_Steel", (0.05, 0.055, 0.065), metallic=0.5, roughness=0.5)
    m["interior"] = make_material("Interior_Vinyl", (0.022, 0.024, 0.028), metallic=0.0, roughness=0.85,
                                  double_sided=True)
    m["redaccent"] = make_material("Accent_SportRed", (0.60, 0.02, 0.02), metallic=0.2, roughness=0.3)
    m["spring"] = make_material("Suspension_Spring", (0.20, 0.22, 0.26), metallic=0.6, roughness=0.4)
    return m


def create_empty(name, location=(0, 0, 0), parent=None):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.12
    empty.location = location
    bpy.context.collection.objects.link(empty)
    if parent:
        empty.parent = parent
    return empty


def nose_rake(dy):
    """Front-end shear weight: 1 at the nose cap, 0 from y=-2.30 backwards."""
    if dy >= -2.30:
        return 0.0
    return clamp((-2.30 - dy) / 0.16, 0.0, 1.0)


def apply_nose_rake(bm):
    for v in bm.verts:
        w = nose_rake(v.co.y)
        if w > 0.0:
            v.co.y += w * (v.co.z - 0.60) * 0.085


def link_mesh(name, bm, mats, parent=None, location=(0, 0, 0), recalc=True):
    apply_nose_rake(bm)
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = False
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    bpy.context.collection.objects.link(obj)
    if mats:
        if isinstance(mats, (list, tuple)):
            for mm in mats:
                if mm is not None:
                    obj.data.materials.append(mm)
        else:
            obj.data.materials.append(mats)
    if parent:
        obj.parent = parent
    return obj


def add_box(bm, center, size, mat_idx=0, rot=None):
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    bmesh.ops.scale(bm, vec=Vector(size), verts=verts)
    if rot is not None:
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=rot, verts=verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=verts)
    if mat_idx:
        faces = set()
        for v in verts:
            faces.update(v.link_faces)
        for f in faces:
            f.material_index = mat_idx
    return verts


def add_cyl(bm, center, radius, length, axis="X", segs=12, mat_idx=0, r2=None, cap=True):
    res = bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=segs,
                                radius1=radius, radius2=radius if r2 is None else r2, depth=length)
    verts = res["verts"]
    if axis == "X":
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "Y"), verts=verts)
    elif axis == "Y":
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"), verts=verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=verts)
    if mat_idx:
        faces = set()
        for v in verts:
            faces.update(v.link_faces)
        for f in faces:
            f.material_index = mat_idx
    return verts


def add_prism(bm, pts, extrude, mat_idx=0, mat_idx_back=None):
    """Closed prism from planar polygon `pts` extruded by vector `extrude`."""
    front = [Vector(p) for p in pts]
    ev = Vector(extrude)
    back = [p + ev for p in front]
    if ev.length < 1e-9:
        vf = [bm.verts.new(p) for p in front]
        try:
            f = bm.faces.new(vf)
            f.material_index = mat_idx
        except ValueError:
            pass
        return
    vf = [bm.verts.new(p) for p in front]
    vb = [bm.verts.new(p) for p in back]
    try:
        f = bm.faces.new(vf)
        f.material_index = mat_idx
        f = bm.faces.new(list(reversed(vb)))
        f.material_index = mat_idx if mat_idx_back is None else mat_idx_back
        n = len(vf)
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((vf[i], vb[i], vb[j], vf[j]))
            f.material_index = mat_idx
    except ValueError:
        pass


def add_revolve(bm, prof, segs, mat_idx=0, center=(0.0, 0.0, 0.0), close=False):
    """Revolve profile [(radius, x), ...] around the X axis."""
    cx, cy, cz = center
    rings = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        rings.append([bm.verts.new((cx + xx, cy + rr * ca, cz + rr * sa)) for (rr, xx) in prof])
    n = len(prof)
    seg_idx = list(range(n if close else n - 1))
    for i in range(segs):
        inext = (i + 1) % segs
        for j in seg_idx:
            jn = (j + 1) % n
            try:
                f = bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jn], rings[i][jn]))
                f.material_index = mat_idx
            except ValueError:
                pass


def add_loft(bm, sections, mat_idx=0, closed=True, caps=False):
    """Loft a list of point-lists (same length) into quads."""
    rings = []
    for sec in sections:
        rings.append([bm.verts.new(Vector(p)) for p in sec])
    n = len(rings[0])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for j in range(n if closed else n - 1):
            jn = (j + 1) % n
            try:
                f = bm.faces.new((a[j], b[j], b[jn], a[jn]))
                f.material_index = mat_idx
            except ValueError:
                pass
    if caps:
        try:
            f = bm.faces.new(list(reversed(rings[0])))
            f.material_index = mat_idx
            f = bm.faces.new(rings[-1])
            f.material_index = mat_idx
        except ValueError:
            pass
    return rings


# ---------------------------------------------------------------------------
# Body shell loft + doors
# ---------------------------------------------------------------------------
def body_stations():
    ys = set()
    base = [-2.560, -2.540, -2.520, -2.497, -2.466, -2.425, -2.370, -2.300, -2.220, -2.130, -2.030, -1.950,
            -1.930, -0.900, -0.880, -0.845, -0.800, -0.755, -0.700, -0.640,
            -0.560, -0.470, -0.380, -0.290, -0.200, -0.115, -0.040, 0.060,
            0.185, 0.245, 0.300, 0.400, 0.520, 0.640, 0.760, 0.880,
            1.000, 1.110, 1.250, 1.380, 1.500, 1.600, 1.700, 1.780, 1.850,
            1.900, 1.960, 2.040, 2.130, 2.230, 2.320, 2.396, 2.455, 2.497, 2.524, 2.542, 2.553, 2.560]
    ys.update(base)
    for ya in (AXF, AXR):
        for i in range(17):
            dy = -ARCH_RY + 2.0 * ARCH_RY * i / 16.0
            ys.add(round(ya + dy, 4))
    ys = sorted(y for y in ys if Y0 - 1e-6 <= y <= Y1 + 1e-6)
    out = []
    for y in ys:
        if not out or y - out[-1] > 0.011:
            out.append(y)
    if out[-1] < Y1 - 1e-6:
        out.append(Y1)
    return out


def end_shrink(y):
    """Chamfer factor for the rounded nose / tail edges."""
    if y < -2.552:
        return 0.945
    if y < -2.532:
        return 0.968
    if y < -2.508:
        return 0.988
    if y < -2.480:
        return 0.997
    if y > 2.552:
        return 0.945
    if y > 2.532:
        return 0.968
    if y > 2.508:
        return 0.988
    if y > 2.480:
        return 0.997
    return 1.0


def build_body(mats, root):
    body_group = create_empty("BodyShell", (0.0, 0.0, 0.0), root)
    ys = body_stations()

    ring_cache = {}
    for y in ys:
        ring = full_ring(y)
        sf = end_shrink(y)
        if sf < 1.0:
            zc0 = 0.72
            ring = [(x * sf, zc0 + (z - zc0) * sf, k) for (x, z, k) in ring]
        ring_cache[y] = ring

    bm_body = bmesh.new()
    bm_doors = {1.0: bmesh.new(), -1.0: bmesh.new()}
    hinges = {1.0: HINGE_L, -1.0: HINGE_R}
    mats4 = [mats["paint"], mats["glass"], mats["gloss"], mats["matte"]]

    ring_v = {y: [bm_body.verts.new((x, y, z)) for (x, z, k) in ring_cache[y]] for y in ys}
    kinds = [k for (x, z, k) in ring_cache[ys[0]]]
    N = len(kinds)

    def is_door(y_mid, j):
        if not (DOOR_Y0 + 1e-6 < y_mid < DOOR_Y1 - 1e-6):
            return 0.0
        k0, k1 = kinds[j], kinds[(j + 1) % N]
        if k0 in (K_SIDE, K_GREEN) and k1 in (K_SIDE, K_GREEN):
            if 4 <= j < 16:
                return 1.0
            if 22 <= j < 34:
                return -1.0
        return 0.0

    for i in range(len(ys) - 1):
        ya, yb = ys[i], ys[i + 1]
        ym = 0.5 * (ya + yb)
        ra, rb = ring_cache[ya], ring_cache[yb]
        for j in range(N):
            jn = (j + 1) % N
            k0, k1 = kinds[j], kinds[jn]
            zm = 0.25 * (ra[j][1] + ra[jn][1] + rb[j][1] + rb[jn][1])
            mname = face_mat(ym, zm, k0, k1)
            side = is_door(ym, j)
            if side == 0.0:
                try:
                    f = bm_body.faces.new((ring_v[ya][j], ring_v[ya][jn],
                                           ring_v[yb][jn], ring_v[yb][j]))
                    f.material_index = MI[mname]
                except ValueError:
                    pass
            else:
                bm = bm_doors[side]
                h = hinges[side]
                vs = []
                for (ridx, yy) in ((j, ya), (jn, ya), (jn, yb), (j, yb)):
                    x, z, _ = ra[ridx] if yy == ya else rb[ridx]
                    vs.append(bm.verts.new((x - h.x, yy - h.y, z - h.z)))
                try:
                    f = bm.faces.new(vs)
                    f.material_index = MI[mname]
                except ValueError:
                    pass

    def add_cap(bm, y, ring, front):
        n = len(ring)
        vs = [bm.verts.new((x, y, z)) for (x, z, k) in ring]
        cz = sum(z for (x, z, k) in ring) / n
        c = bm.verts.new((0.0, y, cz))
        for j in range(n):
            jn = (j + 1) % n
            zt = (ring[j][1] + ring[jn][1] + cz) / 3.0
            if front:
                mn = "matte" if zt < 0.86 else "paint"
                tri = (c, vs[j], vs[jn])
            else:
                mn = "matte" if zt < 0.58 else "paint"
                tri = (c, vs[jn], vs[j])
            try:
                f = bm.faces.new(tri)
                f.material_index = MI[mn]
            except ValueError:
                pass

    add_cap(bm_body, ys[0], ring_cache[ys[0]], True)
    add_cap(bm_body, ys[-1], ring_cache[ys[-1]], False)

    bmesh.ops.remove_doubles(bm_body, verts=bm_body.verts, dist=1e-5)
    body_obj = link_mesh("Body_Panels", bm_body, mats4, parent=body_group, recalc=False)

    for sign, nm in ((1.0, "Door_FL"), (-1.0, "Door_FR")):
        h = hinges[sign]
        pivot = create_empty(nm + "_Pivot", tuple(h), body_group)
        bmesh.ops.remove_doubles(bm_doors[sign], verts=bm_doors[sign].verts, dist=1e-5)
        link_mesh(nm + "_Skin", bm_doors[sign], mats4, parent=pivot, recalc=False)
    return body_group, body_obj


def build_wheel_wells(mats, body_group):
    """Inner walls of the four wheel housings (so arches read as cavities)."""
    bm = bmesh.new()
    for ya in (AXF, AXR):
        for sign in (1.0, -1.0):
            secs = []
            n = 14
            for i in range(n + 1):
                y = ya - ARCH_RY + 2.0 * ARCH_RY * i / n
                z_hi = max(arch_z(y), sm(y, K_SILL)) + 0.015
                x = sign * (XW + 0.015)
                secs.append([(x, y, 0.23), (x, y, z_hi)])
            for i in range(n):
                a0, a1 = secs[i], secs[i + 1]
                vs = [bm.verts.new(p) for p in (a0[0], a1[0], a1[1], a0[1])]
                try:
                    f = bm.faces.new(vs)
                    f.material_index = 0
                except ValueError:
                    pass
    link_mesh("WheelWells_Inner", bm, mats["matte"], parent=body_group, recalc=False)


def build_arch_cladding(mats, body_group):
    """Matte black arch lips following the exact arch cut of the loft."""
    bm = bmesh.new()
    for ya in (AXF, AXR):
        for sign in (1.0, -1.0):
            rows = []
            n = 22
            dys = [-ARCH_RY * 0.995 + 2 * ARCH_RY * 0.995 * i / n for i in range(n + 1)]
            for dy in dys:
                y = ya + dy
                z = max(arch_z(y), sm(y, K_SILL) + 0.004)
                e = 0.01
                z_p = max(arch_z(y + e), sm(y + e, K_SILL) + 0.004)
                z_m = max(arch_z(y - e), sm(y - e, K_SILL) + 0.004)
                ty, tz = 2 * e, (z_p - z_m)
                ln = math.hypot(ty, tz) or 1.0
                ny, nz = -tz / ln, ty / ln       # normal (pointing out of the opening)
                if nz < 0:
                    ny, nz = -ny, -nz

                def P(o_y, o_z, x_off):
                    yy = clamp(y + ny * o_y, Y0, Y1)
                    zz = clamp(z + nz * o_z, 0.20, 1.60)
                    xx = shell_x(yy, zz)
                    return (sign * (xx + x_off), yy, zz)

                rows.append([
                    P(-0.004, -0.022, 0.0),
                    P(0.0, 0.0, 0.012),
                    P(0.056, 0.0, 0.014),
                    P(0.066, 0.0, -0.020),
                ])
            for i in range(len(rows) - 1):
                a, b = rows[i], rows[i + 1]
                for j in range(3):
                    vs = [bm.verts.new(a[j]), bm.verts.new(b[j]),
                          bm.verts.new(b[j + 1]), bm.verts.new(a[j + 1])]
                    try:
                        f = bm.faces.new(vs)
                        f.material_index = 0
                    except ValueError:
                        pass
    link_mesh("Arch_Cladding", bm, mats["matte"], parent=body_group, recalc=True)


# ---------------------------------------------------------------------------
# Interior (dark, glimpsed through the smoked glass)
# ---------------------------------------------------------------------------
def build_interior(mats, root):
    int_group = create_empty("InteriorGroup", (0, 0, 0), root)
    bm = bmesh.new()
    add_box(bm, (0.0, 0.42, 0.33), (1.56, 2.30, 0.06), 0)
    # dashboard + binnacle
    add_box(bm, (0.0, -0.66, 1.02), (1.50, 0.32, 0.16), 0)
    add_box(bm, (0.0, -0.50, 0.86), (1.44, 0.10, 0.26), 0)
    add_box(bm, (0.36, -0.52, 1.115), (0.42, 0.06, 0.05), 0)
    # centre console / tunnel
    add_box(bm, (0.0, -0.05, 0.63), (0.26, 0.95, 0.48), 0)
    # front seats
    for sign in (1.0, -1.0):
        add_box(bm, (sign * 0.38, 0.00, 0.58), (0.48, 0.50, 0.16), 0)
        add_box(bm, (sign * 0.38, 0.26, 0.88), (0.46, 0.16, 0.62), 0,
                rot=Matrix.Rotation(math.radians(-14), 3, "X"))
        add_box(bm, (sign * 0.38, 0.33, 1.20), (0.28, 0.10, 0.16), 0)
    # rear bench
    add_box(bm, (0.0, 0.86, 0.60), (1.20, 0.54, 0.18), 0)
    add_box(bm, (0.0, 1.10, 0.90), (1.18, 0.18, 0.60), 0,
            rot=Matrix.Rotation(math.radians(-16), 3, "X"))
    # door cards
    for sign in (1.0, -1.0):
        add_box(bm, (sign * 0.80, 0.42, 0.80), (0.05, 1.90, 0.82), 0)
    # cargo bulkhead
    add_box(bm, (0.0, 1.62, 0.94), (1.26, 0.10, 1.06), 0)
    link_mesh("Cabin_Interior", bm, mats["interior"], parent=int_group)

    bm = bmesh.new()
    add_box(bm, (0.0, 0.78, 1.545), (1.16, 1.72, 0.03), 0)
    link_mesh("Cabin_Headliner", bm, mats["interior"], parent=int_group)

    sw_pivot = create_empty("SteeringWheelPivot", (0.36, -0.40, 0.99), int_group)
    sw_pivot.rotation_euler = (math.radians(-22), 0.0, 0.0)
    bm = bmesh.new()
    add_cyl(bm, (0.0, 0.0, 0.0), 0.180, 0.036, axis="Y", segs=16, mat_idx=0, cap=True)
    link_mesh("SteeringWheel_Rim", bm, mats["darkano"], parent=sw_pivot)
    return int_group


# ---------------------------------------------------------------------------
# Wheels (22" 5 twin-spoke Y, machined faces, red calipers)
# ---------------------------------------------------------------------------
def spoke_form(bm, ang, r0, r1, w0, w1, x0, x1, mat_idx=0):
    """Tapered spoke segment from radius r0 to r1 at wheel angle ang (YZ plane)."""
    ux, uy, uz = 0.0, math.cos(ang), math.sin(ang)
    tx, ty, tz = 0.0, -math.sin(ang), math.cos(ang)
    vs = []
    for (r, w, x) in ((r0, w0, x0), (r1, w1, x1)):
        for sw in (-1.0, 1.0):
            for sx in (0.0, 1.0):
                xv = x
                vs.append(bm.verts.new((xv, uy * r + ty * w * sw, uz * r + tz * w * sw)))
    # vs order: [(r0,-w,x0),(r0,+w,x0)] then... build two quads shell: 8 verts
    # index: 0:r0 -w, 1:r0 +w, 2:r1 -w, 3:r1 +w  (each duplicated at x and x-thick)
    # Rebuild cleanly: 4 verts at x0 (back) and 4 at x1 (front)
    return vs


def build_wheel(name, mats, parent, width, is_left=True):
    sign = 1.0 if is_left else -1.0
    hw = width * 0.5
    spin = create_empty(name, (0, 0, 0), parent)
    span = WR - RIM_R

    def out(nm, bm, mat, recalc=True):
        """Link a wheel piece, mirrored in X for right-hand wheels."""
        if not is_left:
            for v in bm.verts:
                v.co.x = -v.co.x
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        return link_mesh(nm, bm, mat, parent=spin, recalc=recalc)

    # ---- tyre --------------------------------------------------------
    bm = bmesh.new()
    prof = [(RIM_R, -0.86 * hw), (RIM_R + 0.020, -0.955 * hw), (RIM_R + 0.058, -0.995 * hw),
            (WR - 0.038, -0.995 * hw), (WR - 0.012, -0.945 * hw), (WR, -0.86 * hw)]
    grooves = (-0.42, 0.0, 0.42)
    for g in grooves:
        prof.append((WR, (g - 0.055) * hw * 1.0 - 0.0))
    # rebuild tread explicitly with V grooves
    prof = [(RIM_R, -0.86 * hw), (RIM_R + 0.020, -0.955 * hw), (RIM_R + 0.058, -0.995 * hw),
            (WR - 0.040, -0.995 * hw), (WR - 0.014, -0.945 * hw), (WR, -0.84 * hw)]
    for g in grooves:
        prof.append((WR, (g - 0.048) * hw))
        prof.append((WR - 0.018, (g - 0.032) * hw))
        prof.append((WR - 0.018, (g + 0.032) * hw))
        prof.append((WR, (g + 0.048) * hw))
    prof += [(WR, 0.84 * hw), (WR - 0.014, 0.945 * hw), (WR - 0.040, 0.995 * hw),
             (RIM_R + 0.058, 0.995 * hw), (RIM_R + 0.020, 0.955 * hw), (RIM_R, 0.86 * hw)]
    add_revolve(bm, prof, 32, 0)
    out("_Tire", bm, mats["tire"])

    # ---- rim barrel + bright machined lip ----------------------------
    bm = bmesh.new()
    barrel = [(RIM_R + 0.004, -0.86 * hw), (RIM_R - 0.020, -0.84 * hw), (RIM_R - 0.026, 0.80 * hw),
              (RIM_R - 0.006, 0.86 * hw), (RIM_R + 0.004, 0.90 * hw)]
    add_revolve(bm, barrel, 32, 0)
    out("_Barrel", bm, mats["rim_dark"])

    bm = bmesh.new()
    xo = 0.915 * hw
    lip = [(RIM_R + 0.006, xo - 0.085 * hw), (RIM_R + 0.010, xo - 0.030 * hw),
           (RIM_R + 0.002, xo + 0.006 * hw), (RIM_R - 0.022, xo + 0.010 * hw),
           (RIM_R - 0.034, xo - 0.020 * hw), (RIM_R - 0.028, xo - 0.090 * hw)]
    add_revolve(bm, lip, 32, 0)
    out("_MachinedLip", bm, mats["rim_lip"])

    # dark backing disc so the wheel is not see-through
    bm = bmesh.new()
    add_cyl(bm, (-0.25 * hw, 0, 0), RIM_R - 0.02, 0.03, axis="X", segs=24, mat_idx=0)
    out("_Backing", bm, mats["rim_dark"])

    # ---- 5 Y spokes: dark body + machined front face ------------------
    bm_dark = bmesh.new()
    bm_cut = bmesh.new()
    xf = 0.76 * hw                 # spoke front plane
    xt = 0.56 * hw                 # spoke back plane
    for k in range(5):
        a0 = math.radians(90.0 + k * 72.0)

        def seg(bm, ang, r0, r1, w0, w1, x0_off, wscale=1.0, t=0.0):
            uy, uz = math.cos(ang), math.sin(ang)
            ty, tz = -math.sin(ang), math.cos(ang)
            xa = xf + x0_off
            xb = xa - t
            va = []
            vb = []
            for (r, w) in ((r0, w0 * wscale), (r1, w1 * wscale)):
                for s in (-1.0, 1.0):
                    va.append(bm.verts.new((xa, uy * r + ty * w * s, uz * r + tz * w * s)))
                    vb.append(bm.verts.new((xb, uy * r + ty * w * s, uz * r + tz * w * s)))
            # front quad
            try:
                f = bm.faces.new((va[0], va[1], va[3], va[2])); f.material_index = 0
            except ValueError:
                pass
            for (i0, i1) in ((0, 1), (1, 3), (3, 2), (2, 0)):
                try:
                    f = bm.faces.new((va[i0], vb[i0], vb[i1], va[i1])); f.material_index = 0
                except ValueError:
                    pass

        # stem
        seg(bm_dark, a0, 0.082, 0.170, 0.030, 0.026, 0.018, 1.0, 0.085)
        seg(bm_cut, a0, 0.086, 0.166, 0.030, 0.026, 0.022, 0.78, 0.010)
        # arms
        for da in (-0.24, 0.24):
            ang = a0 + da
            r0a, r1a = 0.165, RIM_R - 0.032
            seg(bm_dark, ang, r0a, r1a, 0.026, 0.021, 0.010, 1.0, 0.085)
            seg(bm_cut, ang, r0a + 0.004, r1a - 0.004, 0.026, 0.021, 0.015, 0.76, 0.010)
        # fill the crotch of the Y
        seg(bm_dark, a0, 0.150, 0.190, 0.044, 0.040, 0.012, 1.0, 0.085)
    out("_SpokesDark", bm_dark, mats["rim_dark"])
    out("_SpokesMachined", bm_cut, mats["rim_lip"])

    # ---- hub, centre cap, lug bolts -----------------------------------
    bm = bmesh.new()
    add_cyl(bm, (0.62 * hw, 0.0, 0.0), 0.085, 0.10, axis="X", segs=18, mat_idx=0, cap=True)
    out("_Hub", bm, mats["rim_dark"])
    bm = bmesh.new()
    add_cyl(bm, (0.795 * hw, 0.0, 0.0), 0.040, 0.014, axis="X", segs=14, mat_idx=0)
    out("_CenterCap", bm, mats["rim_lip"])
    bm = bmesh.new()
    for k in range(5):
        a = math.radians(90.0 + 36.0 + k * 72.0)
        add_cyl(bm, (0.775 * hw, 0.058 * math.cos(a), 0.058 * math.sin(a)),
                0.011, 0.018, axis="X", segs=6, mat_idx=0)
    out("_LugNuts", bm, mats["darkano"])
    return spin


def build_brakes_knuckle(tag, mats, parent, sign, caliper_ang, caliper_w=0.10, disc_r=0.215):
    """Disc + red caliper (do not spin)."""
    bm = bmesh.new()
    disc = [(0.085, -0.012), (0.085, 0.012), (disc_r, 0.012), (disc_r, -0.012)]
    add_revolve(bm, disc, 26, 0, close=True)
    link_mesh(f"BrakeRotor_{tag}", bm, mats["rotor"], parent=parent)

    bm = bmesh.new()
    # arc-shaped caliper block
    segs = 7
    a0 = caliper_ang - caliper_w
    a1 = caliper_ang + caliper_w
    r_in, r_out = 0.145, disc_r + 0.030
    ro, ri = [], []
    for i in range(segs + 1):
        a = lerp(a0, a1, i / segs)
        ro.append((r_out, a))
        ri.append((r_in, a))
    xa, xb = sign * 0.030, sign * 0.105
    for i in range(segs):
        (ra0, aa0), (ra1, aa1) = ro[i], ro[i + 1]
        (rb0, ab0), (rb1, ab1) = ri[i], ri[i + 1]
        pts_f = [(xa, ra0 * math.cos(aa0), ra0 * math.sin(aa0)),
                 (xa, ra1 * math.cos(aa1), ra1 * math.sin(aa1)),
                 (xa, rb1 * math.cos(ab1), rb1 * math.sin(ab1)),
                 (xa, rb0 * math.cos(ab0), rb0 * math.sin(ab0))]
        vs_f = [bm.verts.new(p) for p in pts_f]
        vs_b = [bm.verts.new((xb, p[1], p[2])) for p in pts_f]
        try:
            f = bm.faces.new(vs_f); f.material_index = 0
            f = bm.faces.new(list(reversed(vs_b))); f.material_index = 0
            for k in range(4):
                kn = (k + 1) % 4
                f = bm.faces.new((vs_f[k], vs_b[k], vs_b[kn], vs_f[kn])); f.material_index = 0
        except ValueError:
            pass
    link_mesh(f"BrakeCaliper_{tag}", bm, mats["caliper"], parent=parent, recalc=True)


def build_suspension_and_wheels(mats, root):
    susp_group = create_empty("SuspensionAndWheels", (0, 0, 0), root)
    specs = [
        ("FL", 1.0, AXF, TIRE_WF, True, math.radians(155)),
        ("FR", -1.0, AXF, TIRE_WF, True, math.radians(25)),
        ("RL", 1.0, AXR, TIRE_WR, False, math.radians(150)),
        ("RR", -1.0, AXR, TIRE_WR, False, math.radians(30)),
    ]
    for tag, sign, y_axle, width, front, cal_ang in specs:
        susp = create_empty(f"Suspension_{tag}", (sign * TRACK, y_axle, WR), susp_group)
        bm = bmesh.new()
        add_box(bm, (-sign * 0.40, 0.0, 0.05), (0.58, 0.11, 0.032), 0)
        add_box(bm, (-sign * 0.34, 0.0, 0.26), (0.52, 0.09, 0.030), 0)
        link_mesh(f"ControlArms_{tag}", bm, mats["chassis"], parent=susp)
        bm = bmesh.new()
        for k in range(5):
            add_cyl(bm, (-sign * 0.22, 0.0, 0.14 + k * 0.048), 0.056, 0.020, axis="Z", segs=10, mat_idx=0, cap=False)
        add_cyl(bm, (-sign * 0.22, 0.0, 0.30), 0.022, 0.34, axis="Z", segs=8, mat_idx=0)
        link_mesh(f"CoilSpring_{tag}", bm, mats["spring"], parent=susp)

        if front:
            knuckle = create_empty(f"SteerKnuckle_{tag}", (0, 0, 0), susp)
            build_brakes_knuckle(tag, mats, knuckle, sign, cal_ang)
            build_wheel(f"Wheel_{tag}", mats, knuckle, width, is_left=(sign > 0))
        else:
            build_brakes_knuckle(tag, mats, susp, sign, cal_ang)
            build_wheel(f"Wheel_{tag}", mats, susp, width, is_left=(sign > 0))
    return susp_group


# ---------------------------------------------------------------------------
# Detail helpers
# ---------------------------------------------------------------------------
def cap_x(y, z):
    """Half width of the end-cap outline at height z."""
    ring = full_ring(y)
    sf = end_shrink(y)
    if sf < 1.0:
        ring = [(x * sf, 0.72 + (z0 - 0.72) * sf, k) for (x, z0, k) in ring]
    half = ring[:20]
    best = 0.0
    for i in range(3, len(half) - 1):
        x0, za, _ = half[i]
        x1, zb_, _ = half[i + 1]
        if abs(zb_ - za) > 1e-6 and (za - z) * (zb_ - z) <= 0:
            best = max(best, lerp(x0, x1, (z - za) / (zb_ - za)))
    return best


def top_z_at(y, x):
    """Height of the top chain (hood / roof / tailgate) at (y, x)."""
    h = half_ring(y)
    chain = [(h[i][0], h[i][1]) for i in range(15, 20)]
    ax = abs(x)
    for i in range(len(chain) - 1):
        x0, z0 = chain[i]
        x1, z1 = chain[i + 1]
        if x1 <= ax <= x0 and x0 > x1 + 1e-9:
            return lerp(z0, z1, (ax - x0) / (x1 - x0))
    return chain[-1][1] if ax < chain[-1][0] else chain[0][1]


def mirror_pts(pts, s):
    return [(s * x, z) for (x, z) in pts]


def prism_xz(bm, pts, y0, y1, mat_idx=0):
    add_prism(bm, [(x, y0, z) for (x, z) in pts], (0.0, y1 - y0, 0.0), mat_idx)


def frame_prism(bm, outer, inner, y0, y1, mat_idx=0):
    """Closed frame between two XZ polygons (outer / inner), extruded in Y."""
    n = len(outer)
    vo_f = [bm.verts.new((x, y0, z)) for (x, z) in outer]
    vo_b = [bm.verts.new((x, y1, z)) for (x, z) in outer]
    vi_f = [bm.verts.new((x, y0, z)) for (x, z) in inner]
    vi_b = [bm.verts.new((x, y1, z)) for (x, z) in inner]
    for i in range(n):
        j = (i + 1) % n
        for quad in ((vo_f[i], vo_f[j], vi_f[j], vi_f[i]),
                     (vi_f[i], vi_f[j], vi_b[j], vi_b[i]),
                     (vo_b[i], vo_b[j], vo_f[j], vo_f[i]),
                     (vo_b[i], vo_b[j], vi_b[j], vi_b[i])):
            try:
                f = bm.faces.new(quad)
                f.material_index = mat_idx
            except ValueError:
                pass


def bar_quad(p0, p1, w):
    """Thin parallelogram around segment p0->p1 (XZ plane) with width w."""
    x0, z0 = p0
    x1, z1 = p1
    dx, dz = x1 - x0, z1 - z0
    ln = math.hypot(dx, dz) or 1.0
    nx, nz = -dz / ln * w * 0.5, dx / ln * w * 0.5
    return [(x0 + nx, z0 + nz), (x1 + nx, z1 + nz), (x1 - nx, z1 - nz), (x0 - nx, z0 - nz)]


def polyline_strokes(bm, strokes, x0, z0, sx, sz, y0, y1, w, mat_idx=0):
    """Extrude unit-square polylines as thin bars onto an XZ plane."""
    for st in strokes:
        for i in range(len(st) - 1):
            (u0, v0), (u1, v1) = st[i], st[i + 1]
            p0 = (x0 + u0 * sx, z0 + v0 * sz)
            p1 = (x0 + u1 * sx, z0 + v1 * sz)
            prism_xz(bm, bar_quad(p0, p1, w), y0, y1, mat_idx)


def side_strip(bm, sign, y, z0, z1, n, half_w, off, mat_idx=0, thick=0.004):
    """Vertical shut-line strip hugging the body side at station y."""
    rows = []
    for i in range(n + 1):
        z = lerp(z0, z1, i / n)
        x = shell_x(y, z) + off
        rows.append(((sign * x, y - half_w, z), (sign * x, y + half_w, z)))
    for i in range(n):
        a0, a1 = rows[i]
        b0, b1 = rows[i + 1]
        vs = [bm.verts.new((p[0] - sign * thick, p[1], p[2])) for p in (a0, b0, b1, a1)]
        vf = [bm.verts.new(p) for p in (a0, b0, b1, a1)]
        for vv in (vf, list(reversed(vs))):
            try:
                f = bm.faces.new(vv)
                f.material_index = mat_idx
            except ValueError:
                pass
        for k in range(4):
            kn = (k + 1) % 4
            try:
                f = bm.faces.new((vf[k], vs[k], vs[kn], vf[kn]))
                f.material_index = mat_idx
            except ValueError:
                pass


def hood_line(bm, sign, x_of_y, y0, y1, n, half_w, mat_idx=0, off=0.003, thick=0.004):
    """Shut-line strip on the top surface following x = x_of_y(y)."""
    rows = []
    for i in range(n + 1):
        y = lerp(y0, y1, i / n)
        x = x_of_y(y)
        z = top_z_at(y, x) + off
        rows.append(((sign * (x - half_w), z), (sign * (x + half_w), z), y))
    for i in range(n):
        (xa0, za0), (xb0, zb0), y0_ = rows[i]
        (xa1, za1), (xb1, zb1), y1_ = rows[i + 1]
        vtop = [bm.verts.new((p[0], p[2], p[1])) for p in ((xa0, za0, y0_), (xa1, za1, y1_), (xb1, zb1, y1_), (xb0, zb0, y0_))]
        vbot = [bm.verts.new((p[0], p[2], p[1] - thick)) for p in ((xa0, za0, y0_), (xa1, za1, y1_), (xb1, zb1, y1_), (xb0, zb0, y0_))]
        for vv in (vtop, list(reversed(vbot))):
            try:
                f = bm.faces.new(vv)
                f.material_index = mat_idx
            except ValueError:
                pass
        for k in range(4):
            kn = (k + 1) % 4
            try:
                f = bm.faces.new((vtop[k], vbot[k], vbot[kn], vtop[kn]))
                f.material_index = mat_idx
            except ValueError:
                pass


# ---------------------------------------------------------------------------
# Front end: hexagonal grille, big side intakes, slim headlights, splitter
# ---------------------------------------------------------------------------
def build_front_details(mats, body_group):
    yf = Y0
    yfce = yf - 0.014            # front-most plane of the trims
    bm_g = bmesh.new()           # gloss black frames / blades
    bm_m = bmesh.new()           # matte mesh / backing
    bm_h = bmesh.new()           # headlight lens
    bm_d = bmesh.new()           # DRL accent
    bm_c = bmesh.new()           # chrome emblem
    bm_s = bmesh.new()           # splitter

    # ---- central hexagonal grille -------------------------------------
    outer = [(-0.43, 0.405), (0.43, 0.405), (0.515, 0.495), (0.515, 0.675),
             (0.44, 0.765), (-0.44, 0.765), (-0.515, 0.675), (-0.515, 0.495)]
    inner = [(-0.380, 0.450), (0.380, 0.450), (0.462, 0.528), (0.462, 0.650),
             (0.400, 0.722), (-0.400, 0.722), (-0.462, 0.650), (-0.462, 0.528)]
    frame_prism(bm_g, outer, inner, yfce, yf + 0.05, 0)
    prism_xz(bm_m, inner, yf + 0.032, yf + 0.060, 0)
    for zbb in (0.510, 0.580, 0.650):
        add_box(bm_g, (0.0, yfce + 0.022, zbb), (0.80, 0.020, 0.026), 0)
    for i, xt in enumerate((-0.32, -0.16, 0.0, 0.16, 0.32)):
        zc = 0.545 if i % 2 == 0 else 0.615
        add_box(bm_g, (xt, yfce + 0.024, zc), (0.020, 0.018, 0.056), 0)

    # ---- slim upper slot under the hood line --------------------------
    so = [(-0.435, 0.790), (0.435, 0.790), (0.435, 0.862), (-0.435, 0.862)]
    si = [(-0.395, 0.802), (0.395, 0.802), (0.395, 0.850), (-0.395, 0.850)]
    frame_prism(bm_g, so, si, yfce + 0.002, yf + 0.05, 0)
    prism_xz(bm_m, si, yf + 0.034, yf + 0.058, 0)

    # ---- large side intakes framed by blades --------------------------
    io = [(0.552, 0.448), (0.700, 0.412), (0.766, 0.470), (0.774, 0.600),
          (0.774, 0.766), (0.700, 0.790), (0.552, 0.790)]
    ii = [(0.598, 0.496), (0.696, 0.466), (0.729, 0.510), (0.733, 0.600),
          (0.733, 0.730), (0.684, 0.746), (0.598, 0.746)]
    for s in (1.0, -1.0):
        frame_prism(bm_g, mirror_pts(io, s), mirror_pts(ii, s), yfce, yf + 0.05, 0)
        prism_xz(bm_m, mirror_pts(ii, s), yf + 0.030, yf + 0.058, 0)
        for (za, tilt) in ((0.560, -0.022), (0.640, -0.022)):
            q = bar_quad((s * 0.600, za + 0.020), (s * 0.726, za + tilt + 0.020), 0.024)
            prism_xz(bm_g, q, yfce + 0.020, yfce + 0.042, 0)

    # ---- headlights: slim lens + Y DRL --------------------------------
    lens = [(0.445, 0.866), (0.600, 0.856), (0.762, 0.848), (0.762, 0.928),
            (0.600, 0.920), (0.445, 0.910)]
    bez = [(0.432, 0.855), (0.600, 0.845), (0.772, 0.837), (0.772, 0.938),
           (0.600, 0.930), (0.432, 0.920)]
    for s in (1.0, -1.0):
        prism_xz(bm_g, mirror_pts(bez, s), yf + 0.006, yf + 0.05, 0)
        prism_xz(bm_h, mirror_pts(lens, s), yfce, yfce + 0.03, 0)
        for (p0, p1, w) in (((0.470, 0.888), (0.575, 0.888), 0.011),
                            ((0.575, 0.888), (0.742, 0.912), 0.010),
                            ((0.575, 0.888), (0.742, 0.866), 0.010)):
            prism_xz(bm_d, bar_quad((s * p0[0], p0[1]), (s * p1[0], p1[1]), w),
                     yfce - 0.002, yfce + 0.008, 0)

    # ---- bumper corner air-curtain slots ------------------------------
    bm_cur = bmesh.new()
    for s in (1.0, -1.0):
        rows = []
        for i in range(7):
            z = lerp(0.455, 0.760, i / 6.0)
            y0_, y1_ = -2.520, -2.452
            # follow the shell on the rounded corner
            def cx(yy, zz):
                return min(cap_x(Y0, zz) - 0.002, shell_x(yy, zz)) + 0.007
            rows.append(((s * cx(y0_, z), y0_, z), (s * cx(y1_, z), y1_, z)))
        for i in range(len(rows) - 1):
            a, b = rows[i], rows[i + 1]
            quad = [a[0], a[1], b[1], b[0]]
            vf = [bm_cur.verts.new(p) for p in quad]
            vb = [bm_cur.verts.new((p[0] - s * 0.02, p[1] + 0.012, p[2])) for p in quad]
            for vv in (vf, list(reversed(vb))):
                try:
                    f = bm_cur.faces.new(vv); f.material_index = 0
                except ValueError:
                    pass
            for k in range(4):
                kn = (k + 1) % 4
                try:
                    f = bm_cur.faces.new((vf[k], vb[k], vb[kn], vf[kn])); f.material_index = 0
                except ValueError:
                    pass
    link_mesh("Front_Corner_Vents", bm_cur, mats["gloss"], parent=body_group, recalc=False)

    # ---- shield emblem on the nose ------------------------------------
    shield = [(0.0, 0.950), (0.036, 0.940), (0.036, 0.906), (0.0, 0.882),
              (-0.036, 0.906), (-0.036, 0.940)]
    prism_xz(bm_c, shield, yfce - 0.002, yf + 0.02, 0)

    # ---- splitter blade ------------------------------------------------
    xs = [-0.80, -0.72, -0.58, -0.40, -0.20, 0.0, 0.20, 0.40, 0.58, 0.72, 0.80]
    secs = []
    for x in xs:
        drop = 0.050 * (abs(x) / 0.80) ** 2.2
        yy = -2.596 + drop
        secs.append([(x, -2.48, 0.372), (x, yy, 0.352), (x, yy + 0.040, 0.324),
                     (x, -2.48, 0.330)])
    add_loft(bm_s, secs, 0, closed=True, caps=True)

    link_mesh("Front_Trims", bm_g, mats["gloss"], parent=body_group)
    link_mesh("Front_Mesh", bm_m, mats["matte"], parent=body_group)
    link_mesh("Front_Headlights", bm_h, mats["headlight"], parent=body_group)
    link_mesh("Front_DRL", bm_d, mats["reverse"], parent=body_group)
    link_mesh("Front_Emblem", bm_c, mats["chrome"], parent=body_group, recalc=True)
    link_mesh("Front_Splitter", bm_s, mats["gloss"], parent=body_group, recalc=True)


# ---------------------------------------------------------------------------
# Rear end: light bar + Y lamps, tailgate, diffuser, quad exhaust
# ---------------------------------------------------------------------------
EXHAUST_TIPS = []


def build_rear_details(mats, body_group):
    """Rear end. Outward = +Y, tail cap plane at Y1."""
    yt = Y1
    IN = yt - 0.045              # embed plane inside the tailgate
    bm_g = bmesh.new()
    bm_m = bmesh.new()
    bm_red = bmesh.new()
    bm_wrap = bmesh.new()
    bm_rev = bmesh.new()
    bm_plate = bmesh.new()
    bm_ch = bmesh.new()
    bm_ex = bmesh.new()
    bm_bore = bmesh.new()
    bm_sp = bmesh.new()

    # ---- full-width gloss light bar bezel -----------------------------
    hw = 0.778
    bez = [(-hw + 0.030, 0.938), (hw - 0.030, 0.938), (hw, 0.962), (hw, 1.046),
           (hw - 0.030, 1.070), (-hw + 0.030, 1.070), (-hw, 1.046), (-hw, 0.962)]
    prism_xz(bm_g, bez, yt + 0.013, IN, 0)

    # red LED bar + Y elements each side
    prism_xz(bm_red, [(-0.555, 0.996), (0.555, 0.996), (0.555, 1.016), (-0.555, 1.016)],
             yt + 0.023, yt - 0.01, 0)
    for s in (1.0, -1.0):
        for (p0, p1, w) in (((0.548, 1.006), (0.726, 1.029), 0.015),
                            ((0.548, 1.006), (0.726, 0.982), 0.015),
                            ((0.548, 1.006), (0.566, 0.958), 0.014)):
            prism_xz(bm_red, bar_quad((s * p0[0], p0[1]), (s * p1[0], p1[1]), w),
                     yt + 0.022, yt - 0.01, 0)
        # wrap-around side LED segment on the rear quarter
        rows = []
        rows_ = []
        for i in range(6):
            y = lerp(2.310, 2.540, i / 5.0)
            xo = shell_x(y, 1.004) + 0.006
            rows.append(((s * xo, y, 0.992), (s * (xo - 0.010), y, 1.028)))
        for i in range(5):
            a, b = rows[i], rows[i + 1]
            vs = [bm_wrap.verts.new(p) for p in (a[0], a[1], b[1], b[0])]
            vs2 = [bm_wrap.verts.new((p[0] - s * 0.012, p[1], p[2])) for p in (a[0], a[1], b[1], b[0])]
            for vv in (vs, list(reversed(vs2))):
                try:
                    f = bm_wrap.faces.new(vv)
                    f.material_index = 0
                except ValueError:
                    pass
            for k in range(4):
                kn = (k + 1) % 4
                try:
                    f = bm_wrap.faces.new((vs[k], vs2[k], vs2[kn], vs[kn]))
                    f.material_index = 0
                except ValueError:
                    pass
    # reverse lamps under the bar
    for s in (1.0, -1.0):
        prism_xz(bm_rev, [(s * 0.600, 0.902), (s * 0.716, 0.896), (s * 0.720, 0.922), (s * 0.604, 0.926)],
                 yt + 0.019, yt - 0.01, 0)

    # ---- tailgate trims / plate / emblems -----------------------------
    prism_xz(bm_g, [(-0.735, 0.860), (0.735, 0.860), (0.735, 0.926), (-0.735, 0.926)],
             yt + 0.008, IN, 0)
    prism_xz(bm_m, [(-0.295, 0.640), (0.295, 0.640), (0.295, 0.800), (-0.295, 0.800)],
             yt + 0.006, IN, 0)
    prism_xz(bm_plate, [(-0.260, 0.660), (0.260, 0.660), (0.260, 0.782), (-0.260, 0.782)],
             yt + 0.018, yt - 0.01, 0)

    # "URUS" lettering (thin strokes, right side of the tailgate)
    strokes_U = [[(0, 1), (0, 0.22), (0.16, 0), (0.44, 0), (0.60, 0.22), (0.60, 1)]]
    strokes_R = [[(0, 0), (0, 1), (0.44, 1), (0.60, 0.86), (0.60, 0.62), (0.44, 0.50), (0, 0.50)],
                 [(0.34, 0.50), (0.60, 0)]]
    strokes_S = [[(0.60, 0.86), (0.44, 1), (0.16, 1), (0, 0.86), (0, 0.68), (0.16, 0.56),
                  (0.44, 0.44), (0.60, 0.32), (0.60, 0.14), (0.44, 0), (0.16, 0), (0, 0.14)]]
    letters = [strokes_U, strokes_R, strokes_U, strokes_S]
    x0 = -0.150
    for i, st in enumerate(letters):
        mir = [[(0.60 - u, v) for (u, v) in line] for line in st]
        polyline_strokes(bm_ch, mir, x0 - i * 0.052, 0.872, 0.050, 0.040,
                         yt + 0.020, yt + 0.010, 0.0075)
    # shield emblem on the left of the tailgate
    shield = [(-0.452, 0.920), (-0.388, 0.920), (-0.388, 0.886), (-0.420, 0.862), (-0.452, 0.886)]
    prism_xz(bm_ch, shield, yt + 0.020, yt + 0.010, 0)

    # ---- diffuser + fins ----------------------------------------------
    diff = [(-0.775, 0.616), (0.775, 0.616), (0.702, 0.424), (-0.702, 0.424)]
    prism_xz(bm_m, diff, yt + 0.012, yt - 0.07, 0)
    for x in (-0.600, -0.300, 0.0, 0.300, 0.600):
        fin = [Vector((x - 0.011, yt + 0.010, 0.608)), Vector((x - 0.011, yt + 0.048, 0.608)),
               Vector((x - 0.011, yt + 0.030, 0.436)), Vector((x - 0.011, yt + 0.010, 0.436))]
        add_prism(bm_g, fin, Vector((0.022, 0.0, 0.0)), 0)
    prism_xz(bm_g, [(-0.762, 0.618), (0.762, 0.618), (0.764, 0.646), (-0.764, 0.646)],
             yt + 0.014, yt - 0.05, 0)

    # ---- quad trapezoidal exhaust tips --------------------------------
    for xc in (-0.535, -0.395, 0.395, 0.535):
        tw, bw, th = 0.128, 0.104, 0.088
        zc = 0.510
        to = [(xc - bw / 2, zc - th / 2), (xc + bw / 2, zc - th / 2),
              (xc + tw / 2, zc + th / 2), (xc - tw / 2, zc + th / 2)]
        ti = [(xc - bw / 2 + 0.018, zc - th / 2 + 0.018), (xc + bw / 2 - 0.018, zc - th / 2 + 0.018),
              (xc + tw / 2 - 0.018, zc + th / 2 - 0.018), (xc - tw / 2 + 0.018, zc + th / 2 - 0.018)]
        y_tip = yt + 0.056
        frame_prism(bm_ex, to, ti, y_tip, yt - 0.03, 0)
        prism_xz(bm_bore, ti, y_tip - 0.010, y_tip - 0.034, 0)
        EXHAUST_TIPS.append((xc, y_tip, zc))

    # ---- rear reflectors ----------------------------------------------
    bm_acc = bmesh.new()
    for s in (1.0, -1.0):
        prism_xz(bm_acc, [(s * 0.660, 0.672), (s * 0.700, 0.672), (s * 0.700, 0.712), (s * 0.660, 0.712)],
                 yt + 0.013, yt - 0.01, 0)

    # ---- roof spoiler over the rear screen ----------------------------
    xs = [-0.645, -0.56, -0.42, -0.24, 0.0, 0.24, 0.42, 0.56, 0.645]
    secs = []
    for x in xs:
        drop = 0.042 * (abs(x) / 0.645) ** 2.4
        secs.append([(x, 1.690, sm(1.690, K_ZT) - drop - 0.004),
                     (x, 1.860, sm(1.860, K_ZT) - drop + 0.010),
                     (x, 2.030, sm(1.860, K_ZT) - drop - 0.012),
                     (x, 2.030, sm(1.860, K_ZT) - drop - 0.040),
                     (x, 1.880, sm(1.880, K_ZT) - drop - 0.056),
                     (x, 1.690, sm(1.690, K_ZT) - drop - 0.040)])
    add_loft(bm_sp, secs, 0, closed=True, caps=True)

    link_mesh("Rear_Trims", bm_g, mats["gloss"], parent=body_group)
    link_mesh("Rear_Matte", bm_m, mats["matte"], parent=body_group)
    link_mesh("TaillightLamps", bm_red, mats["taillight"], parent=body_group)
    link_mesh("Taillight_Wrap", bm_wrap, mats["taillight"], parent=body_group, recalc=False)
    link_mesh("Reverse_Lamps", bm_rev, mats["reverse"], parent=body_group)
    link_mesh("License_Plate", bm_plate, mats["plate"], parent=body_group)
    link_mesh("Rear_Emblems", bm_ch, mats["chrome"], parent=body_group)
    link_mesh("Exhaust_QuadTips", bm_ex, mats["exhaust"], parent=body_group)
    link_mesh("Exhaust_QuadBores", bm_bore, mats["matte"], parent=body_group)
    link_mesh("Rear_Reflectors", bm_acc, mats["redaccent"], parent=body_group)
    link_mesh("Roof_Spoiler", bm_sp, mats["paint"], parent=body_group)


# ---------------------------------------------------------------------------
# Side details: skirts, vents, shut lines, antenna
# ---------------------------------------------------------------------------
def build_side_details(mats, body_group):
    bm_k = bmesh.new()           # gloss skirt / vents
    bm_l = bmesh.new()           # matte shut lines
    bm_a = bmesh.new()           # antenna

    # ---- sill blade between the arches --------------------------------
    ys = [-1.06, -0.90, -0.70, -0.45, -0.20, 0.05, 0.30, 0.55, 0.80, 1.00, 1.15]
    for sign in (1.0, -1.0):
        secs = []
        for y in ys:
            x1 = shell_x(y, 0.44)
            x2 = shell_x(y, 0.33) + 0.014
            x3 = shell_x(y, 0.295) + 0.008
            secs.append([(sign * x1, y, 0.44), (sign * x2, y, 0.345),
                         (sign * x3, y, 0.300), (sign * 0.62, y, 0.290),
                         (sign * x1, y, 0.44)])
        # loft along y
        rings = [[bm_k.verts.new(p) for p in sec[:-1]] for sec in secs]
        for i in range(len(rings) - 1):
            a, b = rings[i], rings[i + 1]
            for j in range(4):
                jn = (j + 1) % 4
                try:
                    f = bm_k.faces.new((a[j], b[j], b[jn], a[jn]))
                    f.material_index = 0
                except ValueError:
                    pass
        for cap, fl in ((rings[0], False), (rings[-1], True)):
            try:
                f = bm_k.faces.new(list(reversed(cap)) if fl else cap)
                f.material_index = 0
            except ValueError:
                pass

    # ---- fender gill vents behind the front arch ----------------------
    bm_v = bmesh.new()
    for sign in (1.0, -1.0):
        for k, (y_top, y_bot) in enumerate(((-0.905, -0.845), (-0.955, -0.895))):
            pts = []
            for (y, z, dy) in ((y_top, 0.985, -0.030), (y_bot, 0.760, -0.026),
                               (y_bot, 0.760, 0.026), (y_top, 0.985, 0.030)):
                pts.append((sign * (shell_x(y, z) + 0.010), y + dy, z))
            add_prism(bm_v, pts, (-sign * 0.030, 0.0, 0.0), 0)
    link_mesh("Side_Vents", bm_v, mats["gloss"], parent=body_group)

    # ---- beltline window trim (reads the DLO on a black car) -----------
    bm_b = bmesh.new()
    for sign in (1.0, -1.0):
        ys = [lerp(-0.865, 1.800, i / 26.0) for i in range(27)]
        rows = []
        for y in ys:
            zb = sm(y, K_ZB)
            x_lo = side_x_at(y, zb - 0.018)
            x_hi = tumble_x(y, zb + 0.012)
            rows.append(((sign * (x_lo + 0.007), y, zb - 0.018),
                         (sign * (x_hi + 0.007), y, zb + 0.012)))
        for i in range(len(rows) - 1):
            a, b = rows[i], rows[i + 1]
            quad = [a[0], b[0], b[1], a[1]]
            vf = [bm_b.verts.new(p) for p in quad]
            vb = [bm_b.verts.new((p[0] - sign * 0.012, p[1], p[2])) for p in quad]
            for vv in (vf, list(reversed(vb))):
                try:
                    f = bm_b.faces.new(vv)
                    f.material_index = 0
                except ValueError:
                    pass
            for k in range(4):
                kn = (k + 1) % 4
                try:
                    f = bm_b.faces.new((vf[k], vb[k], vb[kn], vf[kn]))
                    f.material_index = 0
                except ValueError:
                    pass
    link_mesh("Beltline_Trim", bm_b, mats["gloss"], parent=body_group, recalc=False)

    # ---- door / hood shut lines ---------------------------------------
    for sign in (1.0, -1.0):
        for y in (DOOR_Y0, DOOR_Y1, 0.02):
            if y == 0.02:
                continue
            side_strip(bm_l, sign, y, 0.330, 1.030, 14, 0.006, 0.0018, 0)

    link_mesh("Panel_Gaps", bm_l, mats["matte"], parent=body_group)

    # ---- shark fin antenna --------------------------------------------
    y0, y1 = 1.36, 1.60
    secs = []
    for i in range(7):
        t = i / 6.0
        y = lerp(y0, y1, t)
        zb_ = top_z_at(y, 0.0) - 0.012
        h = 0.055 * math.sin(math.pi * min(1.0, t * 1.15)) ** 0.8
        w = 0.030 * (1.0 - 0.55 * t)
        secs.append([(-w, y, zb_), (w, y, zb_), (w * 0.35, y + 0.030, zb_ + h), (-w * 0.35, y + 0.030, zb_ + h)])
    add_loft(bm_a, secs, 0, closed=True, caps=True)
    link_mesh("Roof_Antenna", bm_a, mats["gloss"], parent=body_group, recalc=True)


# ---------------------------------------------------------------------------
# Door-fitted parts: mirrors + handles (parented to the door pivots)
# ---------------------------------------------------------------------------
def build_door_extras(mats, body_group):
    """Mirrors, mirror glass and handles, authored in hinge-local coordinates."""
    hinges = {1.0: HINGE_L, -1.0: HINGE_R}
    for sign in (1.0, -1.0):
        h = hinges[sign]
        tag = "FL" if sign > 0 else "FR"
        pivot = bpy.data.objects.get(f"Door_{tag}_Pivot")
        if pivot is None:
            continue

        def loc(p):
            return (p[0] - h.x, p[1] - h.y, p[2] - h.z)

        # ---- mirror housing: lofted rounded pod -----------------------
        bm = bmesh.new()
        secs = []
        for (x, y0_, y1_, z0_, z1_, c) in (
                (0.938, -0.610, -0.535, 1.103, 1.160, 0.018),
                (0.984, -0.640, -0.505, 1.090, 1.176, 0.028),
                (1.032, -0.650, -0.496, 1.083, 1.182, 0.032),
                (1.072, -0.642, -0.504, 1.088, 1.176, 0.030),
                (1.098, -0.624, -0.520, 1.098, 1.162, 0.022)):
            cy, cz = 0.5 * (y0_ + y1_), 0.5 * (z0_ + z1_)
            hy, hz = 0.5 * (y1_ - y0_), 0.5 * (z1_ - z0_)
            rr = []
            for (dn, ds) in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
                py, pz = cy + dn * hy, cz + ds * hz
                rr.append((sign * x, py - dn * c, pz))
                rr.append((sign * x, py, pz - ds * c))
            secs.append([loc(p) for p in rr])
        add_loft(bm, secs if sign > 0 else list(reversed(secs)), 0, closed=True, caps=True)
        link_mesh(f"DoorMirror_{tag}", bm, mats["paint"], parent=pivot)

        bm = bmesh.new()
        add_box(bm, loc((sign * 1.036, -0.492, 1.132)), (0.084, 0.008, 0.072), 0)
        link_mesh(f"DoorMirrorGlass_{tag}", bm, mats["glass"], parent=pivot)

        # ---- door handle: gloss bar hugging the skin ------------------
        bm = bmesh.new()
        rows = []
        for i in range(7):
            y = lerp(0.020, 0.215, i / 6.0)
            zc = 0.998
            x = shell_x(y, zc)
            rows.append(((sign * (x + 0.013), y, zc - 0.013), (sign * (x + 0.013), y, zc + 0.013)))
        for i in range(6):
            a, b = rows[i], rows[i + 1]
            quad = (a[0], b[0], b[1], a[1])
            vf = [bm.verts.new(loc(p)) for p in quad]
            vs = [bm.verts.new(loc((p[0] - sign * 0.022, p[1], p[2]))) for p in quad]
            for vv in (vf, list(reversed(vs))):
                try:
                    f = bm.faces.new(vv)
                    f.material_index = 0
                except ValueError:
                    pass
            for k in range(4):
                kn = (k + 1) % 4
                try:
                    f = bm.faces.new((vf[k], vs[k], vs[kn], vf[kn]))
                    f.material_index = 0
                except ValueError:
                    pass
        link_mesh(f"DoorHandle_{tag}", bm, mats["gloss"], parent=pivot, recalc=True)


# ---------------------------------------------------------------------------
# Shading: smooth normals with hard edges kept by dihedral angle
# ---------------------------------------------------------------------------
def shade_angle(obj, angle_deg):
    """Smooth-shade polygons and mark edges sharper than angle_deg as sharp."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    thr = math.radians(angle_deg)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            try:
                ang = e.calc_face_angle(0.0)
            except ValueError:
                ang = 0.0
            e.smooth = ang <= thr
        else:
            e.smooth = True
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    me.update()


def shade_all():
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        nm = obj.name
        if nm in ("Body_Panels", "Door_FL_Skin", "Door_FR_Skin"):
            shade_angle(obj, 30.0)          # panels flow, crease/shoulder stay hard
        elif nm.startswith("Wheel_") and ("Spoke" in nm or "Hub" in nm):
            shade_angle(obj, 34.0)
        elif nm.endswith("_Tire"):
            shade_angle(obj, 38.0)
        else:
            shade_angle(obj, 40.0)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    clear_scene()
    mats = create_materials()
    root = create_empty("Lamborghini_Urus_Root", (0.0, 0.0, 0.0))

    body_group, _ = build_body(mats, root)
    build_wheel_wells(mats, body_group)
    build_arch_cladding(mats, body_group)
    build_front_details(mats, body_group)
    build_rear_details(mats, body_group)
    build_side_details(mats, body_group)
    build_door_extras(mats, body_group)
    build_interior(mats, root)
    build_suspension_and_wheels(mats, root)

    shade_all()

    total_tris = 0
    total_verts = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            me = obj.data
            me.calc_loop_triangles()
            total_tris += len(me.loop_triangles)
            total_verts += len(me.vertices)
    print(f"URUS_STATS verts={total_verts} tris={total_tris}")
    for (tx, ty, tz) in EXHAUST_TIPS:
        print("EXHAUST_TIP blender_local=(%.4f, %.4f, %.4f) babylon=(%.4f, %.4f, %.4f)"
              % (tx, ty, tz, tx, tz, -ty))

    os.makedirs("public/models", exist_ok=True)
    blend_path = os.path.abspath("public/models/lamborghini_urus.blend")
    glb_path = os.path.abspath("public/models/lamborghini_urus.glb")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    print(f"EXPORTED_URUS_GLB {glb_path}")


if __name__ == "__main__":
    main()
