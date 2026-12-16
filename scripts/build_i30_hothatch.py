import math
import os
import shutil
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(
    name,
    base_color,
    metallic=0.0,
    roughness=0.5,
    clearcoat=0.0,
    clearcoat_roughness=0.1,
    emission=(0.0, 0.0, 0.0),
    emission_strength=0.0,
    alpha=1.0,
    double_sided=False,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Clearcoat" in bsdf.inputs:
        bsdf.inputs["Clearcoat"].default_value = clearcoat
    if "Clearcoat Roughness" in bsdf.inputs:
        bsdf.inputs["Clearcoat Roughness"].default_value = clearcoat_roughness
    if "Emission" in bsdf.inputs:
        bsdf.inputs["Emission"].default_value = (*emission, 1.0)
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    return mat


def create_empty(name, location=(0, 0, 0), parent=None):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.12
    empty.location = location
    bpy.context.collection.objects.link(empty)
    if parent:
        empty.parent = parent
    return empty


def link_mesh(name, bm, mat=None, parent=None, location=(0, 0, 0), smooth_angle_deg=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    if smooth_angle_deg is not None:
        for p in mesh.polygons:
            p.use_smooth = True
        mesh.use_auto_smooth = True
        mesh.auto_smooth_angle = math.radians(smooth_angle_deg)
    else:
        for p in mesh.polygons:
            p.use_smooth = False
        mesh.use_auto_smooth = False
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    bpy.context.collection.objects.link(obj)
    if mat:
        if isinstance(mat, list):
            for m in mat:
                obj.data.materials.append(m)
        else:
            obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


PAINT_VARIANTS = {
    "performance_blue": {
        "name": "CarPaint_PerformanceBlue",
        "base_color": (0.0123, 0.1620, 0.4793),  # #1d70b8 sRGB -> linear
        "metallic": 0.26,
        "roughness": 0.30,
        "clearcoat": 0.45,
        "clearcoat_roughness": 0.14,
    },
    "sport_red": {
        "name": "CarPaint_SportRed",
        "base_color": (0.578, 0.013, 0.024),
        "metallic": 0.24,
        "roughness": 0.28,
        "clearcoat": 0.45,
        "clearcoat_roughness": 0.14,
    },
    "nardo_gray": {
        "name": "CarPaint_NardoGray",
        "base_color": (0.195, 0.223, 0.262),
        "metallic": 0.16,
        "roughness": 0.32,
        "clearcoat": 0.40,
        "clearcoat_roughness": 0.16,
    },
}


def create_materials(paint_variant=None):
    mats = {}
    variant_key = paint_variant or os.environ.get("I30_PAINT_VARIANT", "performance_blue")
    pv = PAINT_VARIANTS.get(variant_key, PAINT_VARIANTS["performance_blue"])
    # Vibrant Performance Blue (#1d70b8, metallic 0.26, roughness 0.30)
    mats["paint"] = make_material(
        pv["name"],
        base_color=pv["base_color"],
        metallic=pv["metallic"],
        roughness=pv["roughness"],
        clearcoat=pv["clearcoat"],
        clearcoat_roughness=pv["clearcoat_roughness"],
        double_sided=True,
    )
    # Satin dark anodized trim (grille mesh, wheel wells, cowl, interior wheel/column)
    mats["trim_dark"] = make_material(
        "Trim_DarkAnodized",
        base_color=(0.022, 0.024, 0.030),
        metallic=0.18,
        roughness=0.42,
        clearcoat=0.18,
        clearcoat_roughness=0.25,
        double_sided=True,
    )
    # Gloss black (#111318) for mirrors, B/C pillars, side skirts, diffuser, spoiler wing & lamp masks
    mats["gloss_black"] = make_material(
        "Trim_GlossBlack",
        base_color=(0.0056, 0.0065, 0.0091),
        metallic=0.22,
        roughness=0.14,
        clearcoat=0.85,
        clearcoat_roughness=0.07,
        double_sided=True,
    )
    mats["tail_matte_black"] = make_material(
        "TailPanel_MatteBlack",
        base_color=(0.016, 0.018, 0.024),
        metallic=0.10,
        roughness=0.58,
        double_sided=True,
    )
    mats["accent_red"] = make_material(
        "Accent_SportRed",
        base_color=(0.76, 0.013, 0.062),
        metallic=0.12,
        roughness=0.28,
        clearcoat=0.32,
    )
    mats["chrome"] = make_material(
        "Chrome_Mirror",
        base_color=(0.86, 0.89, 0.93),
        metallic=0.92,
        roughness=0.14,
    )
    mats["cast_alu"] = make_material(
        "Engine_CastAluminum",
        base_color=(0.58, 0.62, 0.68),
        metallic=0.82,
        roughness=0.24,
    )
    mats["wheel_dark"] = make_material(
        "Wheel_DarkPocket",
        base_color=(0.032, 0.036, 0.044),
        metallic=0.45,
        roughness=0.34,
    )
    mats["chassis"] = make_material(
        "Chassis_Steel",
        base_color=(0.052, 0.056, 0.064),
        metallic=0.65,
        roughness=0.50,
        double_sided=True,
    )
    mats["rubber"] = make_material(
        "Tire_Rubber",
        base_color=(0.022, 0.024, 0.029),
        metallic=0.02,
        roughness=0.82,
    )
    # Dark smoked cabin glass (#0a0d12, alpha 0.84, roughness 0.10) reflecting golden-hour sky & hiding interior blocks
    mats["glass"] = make_material(
        "Cabin_Glass_Smoked",
        base_color=(0.0030, 0.0040, 0.0060),
        metallic=0.08,
        roughness=0.10,
        clearcoat=0.72,
        clearcoat_roughness=0.03,
        alpha=0.84,
        double_sided=True,
    )
    bsdf_glass = mats["glass"].node_tree.nodes.get("Principled BSDF")
    if bsdf_glass and "Specular" in bsdf_glass.inputs:
        bsdf_glass.inputs["Specular"].default_value = 0.72
    mats["interior"] = make_material(
        "Interior_Vinyl",
        base_color=(0.042, 0.044, 0.050),
        metallic=0.04,
        roughness=0.68,
        double_sided=True,
    )
    mats["interior_liner"] = make_material(
        "Interior_CockpitLiner_Mat",
        base_color=(0.012, 0.014, 0.018),
        metallic=0.0,
        roughness=0.88,
        double_sided=True,
    )
    mats["turbo_red"] = make_material(
        "Engine_TurboRed",
        base_color=(0.66, 0.035, 0.025),
        metallic=0.24,
        roughness=0.36,
    )
    mats["exhaust_steel"] = make_material(
        "Exhaust_HeatSteel",
        base_color=(0.54, 0.48, 0.42),
        metallic=0.88,
        roughness=0.30,
    )
    mats["brake_rotor"] = make_material(
        "Brake_RotorSteel",
        base_color=(0.34, 0.36, 0.40),
        metallic=0.86,
        roughness=0.36,
    )
    mats["caliper_red"] = make_material(
        "Brake_CaliperRed",
        base_color=(0.72, 0.028, 0.025),
        metallic=0.34,
        roughness=0.32,
    )
    mats["coil_blue"] = make_material(
        "Suspension_Spring",
        base_color=(0.12, 0.34, 0.72),
        metallic=0.45,
        roughness=0.34,
    )
    mats["headlight_lamp"] = make_material(
        "Lamp_Headlight",
        base_color=(0.94, 0.97, 1.0),
        metallic=0.04,
        roughness=0.10,
        emission=(0.96, 0.98, 1.0),
        emission_strength=1.55,
    )
    mats["taillight_lamp"] = make_material(
        "Lamp_Taillight",
        base_color=(0.35, 0.004, 0.002),
        metallic=0.04,
        roughness=0.14,
        emission=(1.0, 0.006, 0.0),
        emission_strength=1.45,
    )
    mats["reverse_white"] = make_material(
        "Lamp_WhiteReverse",
        base_color=(0.82, 0.85, 0.90),
        metallic=0.04,
        roughness=0.20,
        emission=(0.85, 0.88, 0.94),
        emission_strength=0.22,
    )
    mats["amber_lamp"] = make_material(
        "Lamp_AmberMarker",
        base_color=(0.32, 0.12, 0.01),
        metallic=0.08,
        roughness=0.36,
        emission=(0.75, 0.28, 0.02),
        emission_strength=0.0,
    )
    mats["rear_marker"] = make_material(
        "Lamp_RearMarker",
        base_color=(0.55, 0.020, 0.015),
        metallic=0.06,
        roughness=0.30,
        emission=(0.90, 0.05, 0.02),
        emission_strength=0.35,
    )
    mats["plate_white"] = make_material(
        "Plate_White",
        base_color=(0.88, 0.90, 0.92),
        metallic=0.02,
        roughness=0.42,
    )
    return mats


# ---------------------------------------------------------------------------
# Reference-Faithful Hot Hatch (i30 N style) Proportions
# Car faces -Y (nose = -2.12, tail = +1.98). +Z = Up. +X = Driver Left.
# ---------------------------------------------------------------------------
WHEEL_FRONT_Y = -1.32
WHEEL_REAR_Y = 1.33
WHEEL_RADIUS_F = 0.335
WHEEL_RADIUS_R = 0.335
WHEEL_TRACK_FRONT = 0.802
WHEEL_TRACK_REAR = 0.816
ARCH_CUT_F = 0.365
ARCH_CHAMFER_F = 0.392
ARCH_CUT_R = 0.367
ARCH_CHAMFER_R = 0.395

ARCH_DEGS = (-18.0, 2.0, 24.0, 48.0, 70.0, 90.0, 110.0, 132.0, 156.0, 178.0, 198.0)
CENTER_DECK_X = [-0.56, -0.37, -0.18, 0.0, 0.18, 0.37, 0.56]

NOSE_Y = -2.12
TAIL_Y = 1.98  # Compact hot-hatch rear overhang matching side/rear reference
HOOD_FRONT_Y = -1.96
COWL_Y = -0.90  # ~15% shorter hood & cab-forward windshield base
DOOR_FRONT_Y = -0.75
BPILLAR_Y = 0.30
DOOR_REAR_Y = 0.88


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def add_clean_quad(bm, v1, v2, v3, v4, mat_idx=0, flip=False):
    """Add planar quad or split along minimum-dihedral diagonal to prevent shading spikes."""
    p1, p2, p3, p4 = v1.co, v2.co, v3.co, v4.co

    def tri_n(a, b, c):
        n = (b - a).cross(c - a)
        ln = n.length
        return n / ln if ln > 1e-9 else Vector((0.0, 0.0, 1.0))

    dot_a = tri_n(p1, p2, p3).dot(tri_n(p1, p3, p4))
    dot_b = tri_n(p1, p2, p4).dot(tri_n(p2, p3, p4))

    if dot_a > 0.999985 and dot_b > 0.999985:
        verts = (v4, v3, v2, v1) if flip else (v1, v2, v3, v4)
        f = bm.faces.new(verts)
        f.material_index = mat_idx
        return f

    diag_a = (p1 - p3).length
    diag_b = (p2 - p4).length
    if abs(dot_a - dot_b) > 1e-6:
        use_a = dot_a >= dot_b
    else:
        use_a = diag_a <= diag_b

    if use_a:
        t1 = (v3, v2, v1) if flip else (v1, v2, v3)
        t2 = (v4, v3, v1) if flip else (v1, v3, v4)
    else:
        t1 = (v4, v2, v1) if flip else (v1, v2, v4)
        t2 = (v4, v3, v2) if flip else (v2, v3, v4)

    f1 = bm.faces.new(t1)
    f2 = bm.faces.new(t2)
    f1.material_index = mat_idx
    f2.material_index = mat_idx
    return f1


def add_clean_tri(bm, v1, v2, v3, mat_idx=0, flip=False):
    f = bm.faces.new((v3, v2, v1) if flip else (v1, v2, v3))
    f.material_index = mat_idx
    return f


def nose_sweep_y(x):
    """Broad planted i30 N front bumper curvature without pointy beak."""
    nx = min(1.0, abs(x) / 0.88)
    return NOSE_Y + 0.215 * (nx ** 2.20)


def tail_sweep_y(x):
    """Compact European hot hatch rear bumper wrap."""
    nx = min(1.0, abs(x) / 0.88)
    return TAIL_Y - 0.145 * (nx * nx)


def body_profile_at_y(y):
    """Sporty 5-door hot hatch cross-section with crisp rising crease & smooth rear haunches."""
    nose_taper = 1.0 - 0.122 * (1.0 - smoothstep(NOSE_Y, -1.44, y))
    tail_taper = 1.0 - 0.095 * smoothstep(1.44, TAIL_Y, y)

    front_flare = 0.026 * math.exp(-((y + 1.32) ** 2) / 0.18)
    rear_flare = 0.040 * math.exp(-((y - 1.33) ** 2) / 0.24)
    door_pinch = -0.010 * math.exp(-((y - 0.08) ** 2) / 0.45)

    hw_base = (0.876 + front_flare + rear_flare + door_pinch) * nose_taper * tail_taper
    hw_sill = hw_base - 0.032
    hw_rocker = hw_base + 0.012
    rear_uc_fade = smoothstep(1.70, TAIL_Y, y)
    hw_undercut = hw_base - 0.014 * (1.0 - 0.65 * rear_uc_fade)
    hw_crease = hw_base + 0.018
    rear_crown_tuck = 0.030 * smoothstep(1.46, TAIL_Y, y)
    hw_shoulder = hw_crease - 0.034 - rear_crown_tuck * 0.45
    hw_crown = hw_crease - 0.094 - rear_crown_tuck

    if y < -1.68:
        z_sill = 0.205 + 0.048 * (1.0 - smoothstep(NOSE_Y, -1.68, y))
    elif y > 1.64:
        z_sill = 0.205 + 0.175 * smoothstep(1.64, TAIL_Y, y)
    else:
        z_sill = 0.205

    z_rocker = z_sill + (0.088 - 0.042 * smoothstep(1.64, TAIL_Y, y))
    z_undercut = (
        0.515
        + 0.068 * smoothstep(-0.75, 1.55, y)
        - 0.055 * (1.0 - smoothstep(NOSE_Y, -1.40, y))
    )

    # Pronounced rising side character crease connecting front fender eyebrow straight into taillight
    crease_t = min(1.0, (y + 1.32) / 3.00)
    crease_line = 0.778 + 0.150 * crease_t - 0.014 * smoothstep(1.60, TAIL_Y, y)
    u_front_cr = max(0.0, min(1.0, (-1.32 - y) / (-1.32 - NOSE_Y)))
    nose_dip = -0.126 * (u_front_cr ** 1.15)
    z_crease = crease_line + nose_dip

    # Taper front & rear shoulder smoothly so hood crown stays cleanly above fender brow
    rear_shoulder_blend = smoothstep(1.42, TAIL_Y, y)
    front_sh_drop = 0.020 * u_front_cr
    z_shoulder = z_crease + (0.046 - 0.024 * rear_shoulder_blend - front_sh_drop)
    z_belt = z_crease + (0.086 - 0.048 * rear_shoulder_blend)

    # Smooth monotonic convex hood wedge from cab-forward cowl (y = -0.90) down to nose lip
    if y < COWL_Y:
        u_hood = max(0.0, min(1.0, (COWL_Y - y) / (COWL_Y - NOSE_Y)))
        z_crown_edge = 0.892 - 0.252 * (u_hood ** 1.38)
        z_crown_center = z_crown_edge + 0.022 * (1.0 - 0.64 * u_hood)
    else:
        z_crown_edge = z_belt
        z_crown_center = z_crown_edge + 0.016

    return {
        "hw_sill": hw_sill,
        "hw_rocker": hw_rocker,
        "hw_undercut": hw_undercut,
        "hw_crease": hw_crease,
        "hw_shoulder": hw_shoulder,
        "hw_crown": hw_crown,
        "z_sill": z_sill,
        "z_rocker": z_rocker,
        "z_undercut": z_undercut,
        "z_crease": z_crease,
        "z_shoulder": z_shoulder,
        "z_belt": z_belt,
        "z_crown_edge": z_crown_edge,
        "z_crown_center": z_crown_center,
    }


def arch_points(yc, r_arch, z_center):
    pts = []
    for deg in ARCH_DEGS:
        ang = math.radians(deg)
        yy = yc - r_arch * math.cos(ang)
        zz = max(0.205, z_center + r_arch * math.sin(ang))
        pts.append((yy, zz, ang))
    return pts


def hood_front_y_at(x):
    return nose_sweep_y(min(0.56, abs(x))) + 0.125


def hood_ridge_x_at(y):
    prog = max(0.0, min(1.0, (COWL_Y - y) / (COWL_Y - (-1.98))))
    return 0.42 - 0.05 * prog


def deck_z_at(x, y):
    p = body_profile_at_y(y)
    t = min(1.0, abs(x) / 0.56)
    z = p["z_crown_center"] * (1.0 - t * t * 0.34) + p["z_crown_edge"] * (t * t * 0.34)
    # Crisp converging twin hood character creases framing center power-dome
    if y <= COWL_Y and abs(x) <= 0.48:
        rx = hood_ridge_x_at(y)
        ridge = max(0.0, 1.0 - abs(abs(x) - rx) / 0.115)
        lng = smoothstep(-2.10, -1.86, y) * (1.0 - 0.18 * smoothstep(-1.12, COWL_Y, y))
        z += 0.018 * ridge * lng
    return z


def build_body_and_panels(mats, root):
    body_group = create_empty("BodyShell", (0, 0, 0), root)
    bm = bmesh.new()

    def build_radial_fender_arch(yc, zc, r_chamfer, y_fwd, y_aft, sign):
        """Build 11-station planar-clean radial fender loop around wheel arch with zero twisted quads."""
        flip = sign < 0
        arch_pts = arch_points(yc, r_chamfer, zc)
        # Outer fender perimeter coordinates matching front bumper / crease / door 1-to-1
        p_fwd = body_profile_at_y(y_fwd)
        p_aft = body_profile_at_y(y_aft)
        y_top_pts = [
            y_fwd,
            y_fwd + (yc - y_fwd) * 0.52,
            yc,
            yc + (y_aft - yc) * 0.48,
            y_aft,
        ]
        p_top = [body_profile_at_y(yy) for yy in y_top_pts]

        frame_coords = [
            (p_fwd["hw_sill"], y_fwd, p_fwd["z_sill"]),
            (p_fwd["hw_rocker"], y_fwd, p_fwd["z_rocker"]),
            (p_fwd["hw_undercut"], y_fwd, p_fwd["z_undercut"]),
            (p_fwd["hw_crease"], y_fwd, p_fwd["z_crease"]),
            (p_top[1]["hw_crease"], y_top_pts[1], p_top[1]["z_crease"]),
            (p_top[2]["hw_crease"], y_top_pts[2], p_top[2]["z_crease"]),
            (p_top[3]["hw_crease"], y_top_pts[3], p_top[3]["z_crease"]),
            (p_aft["hw_crease"], y_aft, p_aft["z_crease"]),
            (p_aft["hw_undercut"], y_aft, p_aft["z_undercut"]),
            (p_aft["hw_rocker"], y_aft, p_aft["z_rocker"]),
            (p_aft["hw_sill"], y_aft, p_aft["z_sill"]),
        ]

        v_arch = []
        v_mid = []
        v_frame = []
        for idx, (ay, az, ang) in enumerate(arch_pts):
            pa = body_profile_at_y(ay)
            crest = max(0.0, math.sin(ang)) ** 0.70
            # Match sill, rocker, undercut, and crease planes smoothly around wheel arch
            if idx in (0, 10):
                hw_a = pa["hw_sill"] + 0.008
                az = pa["z_sill"]
            elif idx in (1, 9):
                hw_a = pa["hw_rocker"] + 0.006
            elif idx in (2, 8):
                hw_a = pa["hw_undercut"] + 0.006
            else:
                hw_a = pa["hw_crease"] + 0.004 * crest
            fx, fy, fz = frame_coords[idx]
            mx = 0.54 * hw_a + 0.46 * fx + 0.003 * crest
            my = 0.54 * ay + 0.46 * fy
            mz = 0.54 * az + 0.46 * fz

            v_arch.append(bm.verts.new(Vector((sign * hw_a, ay, az))))
            v_mid.append(bm.verts.new(Vector((sign * mx, my, mz))))
            v_frame.append(bm.verts.new(Vector((sign * fx, fy, fz))))

        for k in range(len(v_arch) - 1):
            add_clean_quad(bm, v_arch[k], v_arch[k + 1], v_mid[k + 1], v_mid[k], 0, flip=flip)
            add_clean_quad(bm, v_mid[k], v_mid[k + 1], v_frame[k + 1], v_frame[k], 0, flip=flip)

        # Bottom underbody sill tuck triangles/quads for fwd & aft sill legs
        v_in_f = bm.verts.new(Vector((sign * (p_fwd["hw_sill"] - 0.11), y_fwd, p_fwd["z_sill"] - 0.006)))
        v_in_af = bm.verts.new(Vector((sign * (p_aft["hw_sill"] - 0.11), y_aft, p_aft["z_sill"] - 0.006)))
        add_clean_tri(bm, v_in_f, v_frame[0], v_mid[0], 0, flip=(sign > 0))
        add_clean_tri(bm, v_in_f, v_mid[0], v_arch[0], 0, flip=(sign > 0))
        add_clean_tri(bm, v_in_af, v_arch[-1], v_mid[-1], 0, flip=(sign > 0))
        add_clean_tri(bm, v_in_af, v_mid[-1], v_frame[-1], 0, flip=(sign > 0))

        return v_frame, v_in_f, v_in_af, y_top_pts

    def hood_edge_x_at(y):
        if y <= COWL_Y:
            return 0.56
        elif y <= DOOR_FRONT_Y:
            t = smoothstep(COWL_Y, DOOR_FRONT_Y, y)
            return 0.56 * (1.0 - t) + (body_profile_at_y(DOOR_FRONT_Y)["hw_crown"] - 0.025) * t
        else:
            return body_profile_at_y(y)["hw_crown"] - 0.055

    front_corner_refs = {}
    rear_corner_refs = {}

    # Build left (+1) and right (-1) body side skins with continuous rising crease & radial wheel arches
    for sign in (1.0, -1.0):
        flip = sign < 0

        # 1. Radial chamfer-clean Front & Rear Fender Arch Zones
        ff_frame, ff_in_f, ff_in_a, f_top_ys = build_radial_fender_arch(
            WHEEL_FRONT_Y, WHEEL_RADIUS_F, ARCH_CHAMFER_F, -1.76, DOOR_FRONT_Y, sign
        )
        rf_frame, rf_in_f, rf_in_a, r_top_ys = build_radial_fender_arch(
            WHEEL_REAR_Y, WHEEL_RADIUS_R, ARCH_CHAMFER_R, DOOR_REAR_Y, 1.74, sign
        )

        # 2. Front Bumper Cheek Wrap (nose corner rib -> -1.855 -> -1.76), NO 5-gons!
        # Lower sill->crease columns meeting front fender seam vertex-for-vertex (ff_frame[0..3])
        fb_y_cols = [-1.935, -1.855, -1.76]
        fb_lower_grid = []
        for c_idx, yy in enumerate(fb_y_cols):
            p = body_profile_at_y(yy)
            if c_idx == 2:
                col_v = [ff_in_f, ff_frame[0], ff_frame[1], ff_frame[2], ff_frame[3]]
            elif c_idx == 1:
                col_v = [
                    bm.verts.new(Vector((sign * (p["hw_sill"] - 0.10), yy, p["z_sill"] - 0.006))),
                    bm.verts.new(Vector((sign * p["hw_sill"], yy, p["z_sill"]))),
                    bm.verts.new(Vector((sign * p["hw_rocker"], yy, p["z_rocker"]))),
                    bm.verts.new(Vector((sign * p["hw_undercut"], yy, p["z_undercut"]))),
                    bm.verts.new(Vector((sign * p["hw_crease"], yy, 0.682))),  # H4 lifted cleanly for wedge taper
                ]
            else:
                xm_in = 0.50 * (p["hw_sill"] - 0.10) + 0.50 * 0.585
                xm_sl = 0.50 * p["hw_sill"] + 0.50 * 0.690
                xm_rk = 0.50 * p["hw_rocker"] + 0.50 * 0.708
                xm_uc = 0.50 * p["hw_undercut"] + 0.50 * 0.708
                col_v = [
                    bm.verts.new(Vector((sign * xm_in, nose_sweep_y(xm_in) + 0.018, 0.232))),
                    bm.verts.new(Vector((sign * xm_sl, nose_sweep_y(xm_sl) + 0.016, 0.238))),
                    bm.verts.new(Vector((sign * xm_rk, nose_sweep_y(xm_rk) + 0.016, 0.314))),
                    bm.verts.new(Vector((sign * xm_uc, nose_sweep_y(xm_uc) + 0.016, 0.506))),
                    bm.verts.new(Vector((sign * 0.785, -1.915, 0.656))),  # H4b cheek rib
                ]
            fb_lower_grid.append(col_v)

        for i in range(len(fb_lower_grid) - 1):
            for j in range(4):
                add_clean_quad(
                    bm,
                    fb_lower_grid[i][j],
                    fb_lower_grid[i + 1][j],
                    fb_lower_grid[i + 1][j + 1],
                    fb_lower_grid[i][j + 1],
                    0,
                    flip=flip,
                )

        # 3. Upper Fender / Hood Shoulder Band (starting behind swept headlight wedge tip -> f_top_ys[0..4])
        # Matches ff_frame[3..7] 1-to-1 with zero painted wall occluding the swept-back headlight!
        upper_f_ys = [-1.855, f_top_ys[0], f_top_ys[1], f_top_ys[2], f_top_ys[3], f_top_ys[4]]
        upper_f_grid = []
        for idx, yy in enumerate(upper_f_ys):
            p = body_profile_at_y(yy)
            if idx == 0:
                v_cr = fb_lower_grid[1][4]  # H4 rear-lower corner of swept headlight
            else:
                v_cr = ff_frame[idx + 2]  # ff_frame[3,4,5,6,7]

            if idx == 0:
                v_sh = bm.verts.new(Vector((sign * 0.810, -1.805, 0.716)))  # H3 sharp swept rear fender tip
                v_cw = bm.verts.new(Vector((sign * p["hw_crown"], yy, p["z_crown_edge"])))
                y_tp = hood_front_y_at(0.56)
                v_tp = bm.verts.new(Vector((sign * 0.56, y_tp, deck_z_at(0.56, y_tp))))
            else:
                tx = hood_edge_x_at(yy)
                z_tp = deck_z_at(min(0.56, tx), yy) if yy <= COWL_Y else (p["z_belt"] - 0.004)
                v_sh = bm.verts.new(Vector((sign * p["hw_shoulder"], yy, p["z_shoulder"])))
                v_cw = bm.verts.new(Vector((sign * p["hw_crown"], yy, p["z_crown_edge"])))
                v_tp = bm.verts.new(Vector((sign * tx, yy, z_tp)))
            upper_f_grid.append([v_cr, v_sh, v_cw, v_tp])

        front_corner_refs[sign] = {
            "v_h4": fb_lower_grid[1][4],
            "v_h4b": fb_lower_grid[0][4],
            "v_uc0": fb_lower_grid[0][3],
            "v_rk0": fb_lower_grid[0][2],
            "v_sl0": fb_lower_grid[0][1],
            "v_in0": fb_lower_grid[0][0],
            "v_h3": upper_f_grid[0][1],
            "v_cw": upper_f_grid[0][2],
            "v_tp": upper_f_grid[0][3],
            "v_cowl_tp": None,
        }

        for i in range(len(upper_f_grid) - 1):
            if i == 4:
                # Bridge cowl seam (y = -0.90) between f_top_ys[3] and DOOR_FRONT_Y without splitting crease edge
                pc = body_profile_at_y(COWL_Y)
                vc_sh = bm.verts.new(Vector((sign * pc["hw_shoulder"], COWL_Y, pc["z_shoulder"])))
                vc_cw = bm.verts.new(Vector((sign * pc["hw_crown"], COWL_Y, pc["z_crown_edge"])))
                vc_tp = bm.verts.new(Vector((sign * 0.56, COWL_Y, deck_z_at(0.56, COWL_Y))))
                front_corner_refs[sign]["v_cowl_tp"] = vc_tp
                c_a = upper_f_grid[4]
                c_b = upper_f_grid[5]
                add_clean_tri(bm, c_a[0], c_b[0], vc_sh, 0, flip=flip)
                add_clean_tri(bm, c_a[0], vc_sh, c_a[1], 0, flip=flip)
                add_clean_tri(bm, c_b[0], c_b[1], vc_sh, 0, flip=flip)
                add_clean_quad(bm, c_a[1], vc_sh, vc_cw, c_a[2], 0, flip=flip)
                add_clean_quad(bm, vc_sh, c_b[1], c_b[2], vc_cw, 0, flip=flip)
                add_clean_quad(bm, c_a[2], vc_cw, vc_tp, c_a[3], 0, flip=flip)
                add_clean_quad(bm, vc_cw, c_b[2], c_b[3], vc_tp, 0, flip=flip)
            else:
                for j in range(3):
                    add_clean_quad(
                        bm,
                        upper_f_grid[i][j],
                        upper_f_grid[i + 1][j],
                        upper_f_grid[i + 1][j + 1],
                        upper_f_grid[i][j + 1],
                        0,
                        flip=flip,
                    )

        # Sealed painted door-jamb wall behind front fender edge (DOOR_FRONT_Y) so no dark slit appears
        p_df = body_profile_at_y(DOOR_FRONT_Y)
        jamb_f_in = [
            bm.verts.new(Vector((sign * (p_df["hw_rocker"] - 0.065), DOOR_FRONT_Y + 0.005, p_df["z_rocker"] + 0.006))),
            bm.verts.new(Vector((sign * (p_df["hw_undercut"] - 0.060), DOOR_FRONT_Y + 0.005, p_df["z_undercut"]))),
            bm.verts.new(Vector((sign * (p_df["hw_crease"] - 0.060), DOOR_FRONT_Y + 0.005, p_df["z_crease"]))),
            bm.verts.new(Vector((sign * (p_df["hw_shoulder"] - 0.055), DOOR_FRONT_Y + 0.005, p_df["z_shoulder"]))),
            bm.verts.new(Vector((sign * (p_df["hw_crown"] - 0.055), DOOR_FRONT_Y + 0.005, p_df["z_belt"] - 0.004))),
        ]
        jamb_f_out = [ff_frame[9], ff_frame[8], ff_frame[7], upper_f_grid[-1][1], upper_f_grid[-1][2]]
        for k in range(len(jamb_f_out) - 1):
            add_clean_quad(bm, jamb_f_out[k], jamb_f_in[k], jamb_f_in[k + 1], jamb_f_out[k + 1], 0, flip=flip)

        # 4. Rocker Trim under Front Door (-0.75 -> 0.30)
        rk_ys = [DOOR_FRONT_Y, -0.40, -0.05, BPILLAR_Y]
        rk_grid = []
        for idx, yy in enumerate(rk_ys):
            p = body_profile_at_y(yy)
            v0 = ff_in_a if idx == 0 else bm.verts.new(Vector((sign * (p["hw_sill"] - 0.11), yy, p["z_sill"] - 0.006)))
            v1 = ff_frame[10] if idx == 0 else bm.verts.new(Vector((sign * p["hw_sill"], yy, p["z_sill"])))
            v2 = ff_frame[9] if idx == 0 else bm.verts.new(Vector((sign * p["hw_rocker"], yy, p["z_rocker"])))
            v3 = bm.verts.new(Vector((sign * (p["hw_rocker"] - 0.065), yy, p["z_rocker"] + 0.010)))
            rk_grid.append([v0, v1, v2, v3])
        for i in range(len(rk_grid) - 1):
            for j in range(3):
                mat_i = 1 if j in (0, 1) else 0
                add_clean_quad(bm, rk_grid[i][j], rk_grid[i + 1][j], rk_grid[i + 1][j + 1], rk_grid[i][j + 1], mat_i, flip=flip)

        # 5. Rear Door Skin (0.30 -> 0.60 -> 0.90) meeting rear quarter 1-to-1!
        rd_ys = [BPILLAR_Y, 0.60, DOOR_REAR_Y]
        rd_grid = []
        for idx, yy in enumerate(rd_ys):
            p = body_profile_at_y(yy)
            if idx == 0:
                v_in, v_sl, v_rk = rk_grid[-1][0], rk_grid[-1][1], rk_grid[-1][2]
                v_uc = bm.verts.new(Vector((sign * p["hw_undercut"], yy, p["z_undercut"])))
                v_cr = bm.verts.new(Vector((sign * p["hw_crease"], yy, p["z_crease"])))
            elif idx == len(rd_ys) - 1:
                v_in, v_sl, v_rk, v_uc, v_cr = rf_in_f, rf_frame[0], rf_frame[1], rf_frame[2], rf_frame[3]
            else:
                v_in = bm.verts.new(Vector((sign * (p["hw_sill"] - 0.11), yy, p["z_sill"] - 0.006)))
                v_sl = bm.verts.new(Vector((sign * p["hw_sill"], yy, p["z_sill"])))
                v_rk = bm.verts.new(Vector((sign * p["hw_rocker"], yy, p["z_rocker"])))
                v_uc = bm.verts.new(Vector((sign * p["hw_undercut"], yy, p["z_undercut"])))
                v_cr = bm.verts.new(Vector((sign * p["hw_crease"], yy, p["z_crease"])))

            v_sh = bm.verts.new(Vector((sign * p["hw_shoulder"], yy, p["z_shoulder"])))
            v_bl = bm.verts.new(Vector((sign * p["hw_crown"], yy, p["z_belt"])))
            v_in_bl = bm.verts.new(Vector((sign * (p["hw_crown"] - 0.055), yy, p["z_belt"] - 0.008)))
            rd_grid.append([v_in, v_sl, v_rk, v_uc, v_cr, v_sh, v_bl, v_in_bl])

        for i in range(len(rd_grid) - 1):
            for j in range(7):
                mat_i = 1 if j in (0, 1) else 0
                add_clean_quad(bm, rd_grid[i][j], rd_grid[i + 1][j], rd_grid[i + 1][j + 1], rd_grid[i][j + 1], mat_i, flip=flip)

        # Sealed painted door-jamb wall at B-pillar (y = BPILLAR_Y) so no dark void shows at door seam
        p_bp = body_profile_at_y(BPILLAR_Y)
        jamb_r_in = [
            bm.verts.new(Vector((sign * (p_bp["hw_rocker"] - 0.065), BPILLAR_Y - 0.005, p_bp["z_rocker"] + 0.006))),
            bm.verts.new(Vector((sign * (p_bp["hw_undercut"] - 0.060), BPILLAR_Y - 0.005, p_bp["z_undercut"]))),
            bm.verts.new(Vector((sign * (p_bp["hw_crease"] - 0.060), BPILLAR_Y - 0.005, p_bp["z_crease"]))),
            bm.verts.new(Vector((sign * (p_bp["hw_shoulder"] - 0.055), BPILLAR_Y - 0.005, p_bp["z_shoulder"]))),
            bm.verts.new(Vector((sign * (p_bp["hw_crown"] - 0.055), BPILLAR_Y - 0.005, p_bp["z_belt"] - 0.004))),
        ]
        jamb_r_out = [rd_grid[0][2], rd_grid[0][3], rd_grid[0][4], rd_grid[0][5], rd_grid[0][6]]
        for k in range(len(jamb_r_out) - 1):
            add_clean_quad(bm, jamb_r_in[k], jamb_r_out[k], jamb_r_out[k + 1], jamb_r_in[k + 1], 0, flip=flip)

        # 6. Upper Rear Quarter (above crease: 0.88 -> r_top_ys -> 1.74 -> 1.82 -> 1.92)
        upper_r_ys = [r_top_ys[0], r_top_ys[1], r_top_ys[2], r_top_ys[3], r_top_ys[4], 1.82, 1.92]
        upper_r_grid = []
        for idx, yy in enumerate(upper_r_ys):
            p = body_profile_at_y(yy)
            is_tail = (idx == len(upper_r_ys) - 1)
            if idx == 0:
                v_cr = rf_frame[3]
                v_sh = rd_grid[-1][5]
                v_bl = rd_grid[-1][6]
                v_in_bl = rd_grid[-1][7]
            elif idx in (1, 2, 3, 4):
                v_cr = rf_frame[idx + 3]  # rf_frame[4,5,6,7]
                v_sh = bm.verts.new(Vector((sign * p["hw_shoulder"], yy, p["z_shoulder"])))
                v_bl = bm.verts.new(Vector((sign * p["hw_crown"], yy, p["z_belt"])))
                tx = p["hw_crown"] - (0.055 if yy < 1.32 else 0.018)
                v_in_bl = bm.verts.new(Vector((sign * tx, yy, p["z_belt"] - 0.005)))
            else:
                y_cr = tail_sweep_y(p["hw_crease"]) if is_tail else yy
                y_sh = tail_sweep_y(p["hw_shoulder"]) if is_tail else yy
                y_bl = tail_sweep_y(p["hw_crown"]) if is_tail else yy
                tx = p["hw_crown"] - 0.018
                y_tx = tail_sweep_y(tx) if is_tail else yy
                z_drop_sh = 0.014 if is_tail else 0.006
                z_drop_bl = 0.016 if is_tail else 0.010
                z_sh_val = p["z_shoulder"] - z_drop_sh
                z_bl_val = p["z_belt"] - z_drop_bl
                v_cr = bm.verts.new(Vector((sign * p["hw_crease"], y_cr, p["z_crease"] - (0.004 if is_tail else 0.0))))
                v_sh = bm.verts.new(Vector((sign * p["hw_shoulder"], y_sh, z_sh_val)))
                v_bl = bm.verts.new(Vector((sign * p["hw_crown"], y_bl, z_bl_val)))
                v_in_bl = bm.verts.new(Vector((sign * tx, y_tx, z_bl_val - 0.004)))
            upper_r_grid.append([v_cr, v_sh, v_bl, v_in_bl])

        for i in range(len(upper_r_grid) - 1):
            for j in range(3):
                add_clean_quad(bm, upper_r_grid[i][j], upper_r_grid[i + 1][j], upper_r_grid[i + 1][j + 1], upper_r_grid[i][j + 1], 0, flip=flip)

        # 7. Rear Lower Quarter / Bumper Cheek Wrap (1.74 -> 1.82 -> 1.92)
        # Keep lower bumper cheek extending smoothly down behind rear wheel so painted corner flanks diffuser cleanly
        rb_lower_grid = []
        for idx, yy in enumerate([1.74, 1.82, 1.92]):
            p = body_profile_at_y(yy)
            if idx == 0:
                col_v = [rf_in_a, rf_frame[10], rf_frame[9], rf_frame[8], rf_frame[7]]
            else:
                is_tail = (idx == 2)
                z_sl_cheek = 0.258 if idx == 1 else 0.278
                z_rk_cheek = 0.340 if idx == 1 else 0.378
                hw_sl_cheek = p["hw_sill"] - (0.012 if idx == 1 else 0.022)
                hw_rk_cheek = p["hw_rocker"] - (0.012 if idx == 1 else 0.026)
                y_in = tail_sweep_y(hw_sl_cheek - 0.10) - 0.008 if is_tail else yy
                y_sl = tail_sweep_y(hw_sl_cheek) - 0.004 if is_tail else yy
                y_rk = tail_sweep_y(hw_rk_cheek) if is_tail else yy
                y_uc = tail_sweep_y(p["hw_undercut"]) if is_tail else yy
                v_cr = upper_r_grid[5 if idx == 1 else 6][0]
                col_v = [
                    bm.verts.new(Vector((sign * (hw_sl_cheek - 0.10), y_in, z_sl_cheek - 0.004))),
                    bm.verts.new(Vector((sign * hw_sl_cheek, y_sl, z_sl_cheek))),
                    bm.verts.new(Vector((sign * hw_rk_cheek, y_rk, z_rk_cheek))),
                    bm.verts.new(Vector((sign * p["hw_undercut"], y_uc, p["z_undercut"]))),
                    v_cr,
                ]
            rb_lower_grid.append(col_v)

        for i in range(len(rb_lower_grid) - 1):
            for j in range(4):
                add_clean_quad(bm, rb_lower_grid[i][j], rb_lower_grid[i + 1][j], rb_lower_grid[i + 1][j + 1], rb_lower_grid[i][j + 1], 0, flip=flip)

        rear_corner_refs[sign] = {
            "v_cr182": upper_r_grid[5][2],
            "v_bl": upper_r_grid[6][2],
            "v_sh": upper_r_grid[6][1],
            "v_cr": upper_r_grid[6][0],
            "v_uc": rb_lower_grid[2][3],
            "v_rk": rb_lower_grid[2][2],
            "v_sl": rb_lower_grid[2][1],
            "v_in": rb_lower_grid[2][0],
        }

    # Helper to build a rake-aligned sculpted pull handle + dark inner pocket
    crease_rake_deg = math.degrees(math.atan2(0.150, 3.00))

    def add_sculpted_handle_geo(target_bm, sign, y_c, hinge_pt=None, outer_mat=0, pocket_mat=1):
        hp = body_profile_at_y(y_c)
        base_x = sign * (hp["hw_crease"] - 0.002)
        base_z = hp["z_crease"] - 0.038
        origin = Vector((base_x, y_c, base_z))
        if hinge_pt is not None:
            origin = origin - hinge_pt
        rake_rot = Matrix.Rotation(math.radians(crease_rake_deg), 3, "X")

        # Recessed dark finger pocket seated into door skin
        p_box = bmesh.ops.create_cube(target_bm, size=1.0)
        bmesh.ops.scale(target_bm, vec=(0.012, 0.146, 0.030), verts=p_box["verts"])
        bmesh.ops.rotate(target_bm, cent=(0, 0, 0), matrix=rake_rot, verts=p_box["verts"])
        bmesh.ops.translate(target_bm, vec=origin + Vector((-sign * 0.003, 0.0, 0.0)), verts=p_box["verts"])
        for f in target_bm.faces:
            if all(v in p_box["verts"] for v in f.verts):
                f.material_index = pocket_mat

        # Sculpted tapered painted outer pull-grip standing cleanly proud of pocket
        g_slices = [
            (-0.072, 0.000, 0.008, -0.010, 0.010),
            (-0.048, 0.002, 0.015, -0.012, 0.012),
            (0.036, 0.002, 0.015, -0.012, 0.012),
            (0.068, 0.000, 0.010, -0.010, 0.010),
        ]
        g_rings = []
        for ly, x_in, x_out, z_bot, z_top in g_slices:
            pts_l = [
                Vector((sign * x_in, ly, z_bot)),
                Vector((sign * x_out, ly, z_bot * 0.85)),
                Vector((sign * x_out, ly, z_top * 0.85)),
                Vector((sign * x_in, ly, z_top)),
            ]
            g_rings.append([target_bm.verts.new(origin + (rake_rot @ p)) for p in pts_l])
        flip_h = sign < 0
        for i in range(len(g_rings) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(target_bm, g_rings[i][j], g_rings[i + 1][j], g_rings[i + 1][jn], g_rings[i][jn], outer_mat, flip=flip_h)
        add_clean_quad(target_bm, g_rings[0][3], g_rings[0][2], g_rings[0][1], g_rings[0][0], outer_mat, flip=flip_h)
        add_clean_quad(target_bm, g_rings[-1][0], g_rings[-1][1], g_rings[-1][2], g_rings[-1][3], outer_mat, flip=flip_h)

        # Subtle gloss/dark rear lock-cap finisher
        cap_box = bmesh.ops.create_cube(target_bm, size=1.0)
        bmesh.ops.scale(target_bm, vec=(0.011, 0.020, 0.022), verts=cap_box["verts"])
        bmesh.ops.rotate(target_bm, cent=(0, 0, 0), matrix=rake_rot, verts=cap_box["verts"])
        bmesh.ops.translate(target_bm, vec=origin + (rake_rot @ Vector((sign * 0.006, 0.072, 0.0))), verts=cap_box["verts"])
        for f in target_bm.faces:
            if all(v in cap_box["verts"] for v in f.verts):
                f.material_index = pocket_mat

    # Rear door handles (body color + gloss-black pocket aligned to rising shoulder crease)
    for sign in (1.0, -1.0):
        add_sculpted_handle_geo(bm, sign, 0.75, hinge_pt=None, outer_mat=0, pocket_mat=1)

    # -----------------------------------------------------------------------
    # Continuous Sleek Nose Brow & Curved Hood Shutline + Rounded Cheek & Bumper Bridge
    # -----------------------------------------------------------------------
    p_tail = body_profile_at_y(1.92)
    p_1875 = body_profile_at_y(-1.855)
    hw_cw_1875 = p_1875["hw_crown"]

    def build_center_deck(y_rows):
        grid = []
        for y_row in y_rows:
            grid.append([bm.verts.new(Vector((x, y, z))) for x, y, z in y_row])
        for i in range(len(grid) - 1):
            for j in range(len(CENTER_DECK_X) - 1):
                add_clean_quad(bm, grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j], 0)

    # Smooth 3-row painted nose header running seamlessly from curved hood shutline down to grille & headlight brow
    brow_x_base = [-hw_cw_1875, -0.56, -0.37, -0.18, 0.0, 0.18, 0.37, 0.56, hw_cw_1875]
    brow_rows = []
    for row_idx, t_brow in enumerate([0.0, 0.52, 1.0]):
        row = []
        for x in brow_x_base:
            ax = abs(x)
            sgn = 1.0 if x >= 0 else -1.0
            if row_idx == 0:
                if abs(ax - hw_cw_1875) < 1e-4:
                    row.append(front_corner_refs[sgn]["v_cw"])
                    continue
                if abs(ax - 0.56) < 1e-4:
                    row.append(front_corner_refs[sgn]["v_tp"])
                    continue
                y0 = hood_front_y_at(x)
                row.append(bm.verts.new(Vector((x, y0, deck_z_at(x, y0)))))
            elif row_idx == 1:
                y0 = -1.855 if abs(ax - hw_cw_1875) < 1e-4 else hood_front_y_at(x)
                z0 = p_1875["z_crown_edge"] if abs(ax - hw_cw_1875) < 1e-4 else deck_z_at(x, y0)
                if abs(ax - hw_cw_1875) < 1e-4:
                    xf, yf, zf = sgn * 0.702, nose_sweep_y(0.702) + 0.022, 0.702
                elif abs(ax - 0.56) < 1e-4:
                    xf, yf, zf = x, nose_sweep_y(0.56) + 0.014, 0.676
                elif abs(ax - 0.37) < 1e-4:
                    xf, yf, zf = x, nose_sweep_y(0.37) + 0.006, 0.640
                else:
                    xf = x
                    yf = nose_sweep_y(ax) + 0.005
                    zf = 0.638 if abs(ax) < 0.01 else 0.639
                xm = 0.48 * x + 0.52 * xf
                ym = 0.48 * y0 + 0.52 * yf
                zm = 0.48 * z0 + 0.52 * zf + 0.004
                row.append(bm.verts.new(Vector((xm, ym, zm))))
            else:
                if abs(ax - hw_cw_1875) < 1e-4:
                    row.append(bm.verts.new(Vector((sgn * 0.702, nose_sweep_y(0.702) + 0.022, 0.702))))  # H2
                elif abs(ax - 0.56) < 1e-4:
                    row.append(bm.verts.new(Vector((x, nose_sweep_y(0.56) + 0.014, 0.676))))  # H1
                elif abs(ax - 0.37) < 1e-4:
                    row.append(bm.verts.new(Vector((x, nose_sweep_y(0.37) + 0.006, 0.640))))  # H0
                else:
                    row.append(bm.verts.new(Vector((x, nose_sweep_y(ax) + (0.004 if abs(ax) < 0.01 else 0.005), 0.638 if abs(ax) < 0.01 else 0.639))))
        brow_rows.append(row)

    for i in range(len(brow_rows) - 1):
        for j in range(len(brow_x_base) - 1):
            add_clean_quad(bm, brow_rows[i][j], brow_rows[i + 1][j], brow_rows[i + 1][j + 1], brow_rows[i][j + 1], 0)

    # Outer fender eyebrow wing triangles welding brow edge (v_cw -> mid -> H2) seamlessly to swept headlight tip H3!
    for sign in (1.0, -1.0):
        flip = sign < 0
        c_idx = (len(brow_x_base) - 1) if sign > 0 else 0
        v_h3 = front_corner_refs[sign]["v_h3"]
        add_clean_tri(bm, brow_rows[0][c_idx], brow_rows[1][c_idx], v_h3, 0, flip=flip)
        add_clean_tri(bm, brow_rows[1][c_idx], brow_rows[2][c_idx], v_h3, 0, flip=flip)

    # Rounded Front Bumper Corner Cheeks + Sculpted Painted Bridge & Side Air Curtain Surround
    for sign in (1.0, -1.0):
        flip = sign > 0
        f_ref = front_corner_refs[sign]
        v_h4b = f_ref["v_h4b"]
        v_uc0 = f_ref["v_uc0"]
        v_rk0 = f_ref["v_rk0"]
        v_sl0 = f_ref["v_sl0"]
        v_in0 = f_ref["v_in0"]

        # Inner cheek edge bordering lower headlight rim (H5) & side air curtain
        vi_hl = bm.verts.new(Vector((sign * 0.732, nose_sweep_y(0.732) + 0.008, 0.626)))  # H5
        vi_mid = bm.verts.new(Vector((sign * 0.708, nose_sweep_y(0.708) + 0.005, 0.506)))
        vi_ac = bm.verts.new(Vector((sign * 0.710, nose_sweep_y(0.710) + 0.006, 0.312)))
        vi_bot = bm.verts.new(Vector((sign * 0.692, nose_sweep_y(0.692) + 0.008, 0.238)))
        vi_in_bot = bm.verts.new(Vector((sign * 0.585, nose_sweep_y(0.585) + 0.012, 0.232)))

        c_out = (v_h4b, v_uc0, v_rk0, v_sl0, v_in0)
        c_in = (vi_hl, vi_mid, vi_ac, vi_bot, vi_in_bot)
        for r in range(4):
            add_clean_quad(bm, c_out[r], c_out[r + 1], c_in[r + 1], c_in[r], 0, flip=flip)

        # Painted sculpted bumper cheek bridge between swept headlight & side air curtain (welded to hex grille corner)
        vb_corner = brow_rows[2][6 if sign > 0 else 2]  # exact (±0.37, y, 0.640) grille-headlight apex H0
        vb0 = bm.verts.new(Vector((sign * 0.422, nose_sweep_y(0.422) + 0.006, 0.570)))  # H7
        vb1 = bm.verts.new(Vector((sign * 0.568, nose_sweep_y(0.568) + 0.008, 0.584)))  # H6
        vb2 = vi_hl                                                                      # H5
        vb3 = vi_mid
        vb4 = bm.verts.new(Vector((sign * 0.575, nose_sweep_y(0.575) + 0.005, 0.498)))
        vb5 = bm.verts.new(Vector((sign * 0.478, nose_sweep_y(0.478) + 0.006, 0.495)))
        add_clean_tri(bm, vb_corner, vb0, vb5, 0, flip=flip)
        add_clean_quad(bm, vb0, vb1, vb4, vb5, 0, flip=flip)
        add_clean_quad(bm, vb1, vb2, vb3, vb4, 0, flip=flip)

        # Painted lower chin blade below side air curtain sealing cleanly to splitter
        vl0 = bm.verts.new(Vector((sign * 0.365, nose_sweep_y(0.365) + 0.006, 0.302)))
        vl1 = vi_ac
        vl2 = vi_bot
        vl3 = bm.verts.new(Vector((sign * 0.348, nose_sweep_y(0.348) + 0.008, 0.236)))
        add_clean_quad(bm, vl0, vl1, vl2, vl3, 0, flip=flip)

    # Cowl panel shifted forward to y = -0.90..-0.75, extending cleanly under A-pillar feet
    cowl_xs = [-0.748, -0.708, -0.56, -0.37, -0.18, 0.0, 0.18, 0.37, 0.56, 0.708, 0.748]
    cowl_grid = [
        [bm.verts.new(Vector((x, y, deck_z_at(min(0.56, abs(x)), y) - (0.016 if abs(x) > 0.58 else 0.0)))) for x in cowl_xs]
        for y in (COWL_Y, DOOR_FRONT_Y)
    ]
    for j in range(len(cowl_xs) - 1):
        add_clean_quad(bm, cowl_grid[0][j], cowl_grid[0][j + 1], cowl_grid[1][j + 1], cowl_grid[1][j], 0)

    # -----------------------------------------------------------------------
    # Sculpted i30 N Tailgate, Crisp Horizontal Crease, Trapezoidal Plate Pocket
    # & Rounded 2-Step Rear Bumper Corner Cheeks Flanking Central Diffuser
    # -----------------------------------------------------------------------
    tg_xs_glass = [-0.555, -0.45, -0.265, -0.225, 0.0, 0.225, 0.265, 0.45, 0.555]
    tg_xs_body = [-0.625, -0.46, -0.265, -0.225, 0.0, 0.225, 0.265, 0.46, 0.625]
    tg_xs_plate_bot = [-0.625, -0.46, -0.250, -0.210, 0.0, 0.210, 0.250, 0.46, 0.625]
    tg_xs_bot = [-0.615, -0.45, -0.255, -0.215, 0.0, 0.215, 0.255, 0.45, 0.615]

    v_glass_bot = [
        bm.verts.new(Vector((x, tail_sweep_y(x) - 0.088, 0.946)))
        for x in tg_xs_glass
    ]
    v_hatch_lip = [bm.verts.new(Vector((x, tail_sweep_y(x) - 0.022, 0.922))) for x in tg_xs_body]
    v_tail_crest = [bm.verts.new(Vector((x, tail_sweep_y(x) + 0.012, 0.868))) for x in tg_xs_body]
    v_hatch_tuck = [bm.verts.new(Vector((x, tail_sweep_y(x) - 0.008, 0.772))) for x in tg_xs_body]
    v_bump_shelf = [bm.verts.new(Vector((x, tail_sweep_y(x) + 0.020, 0.628))) for x in tg_xs_body]
    v_bump_upper = [bm.verts.new(Vector((x, tail_sweep_y(x) + 0.022, 0.580))) for x in tg_xs_body]
    v_plate_top = [
        bm.verts.new(
            Vector((x, tail_sweep_y(x) + (-0.014 if j in (3, 4, 5) else 0.020), 0.556))
        )
        for j, x in enumerate(tg_xs_body)
    ]
    v_plate_bot = [
        bm.verts.new(
            Vector((x, tail_sweep_y(x) + (-0.014 if j in (3, 4, 5) else 0.008), 0.440))
        )
        for j, x in enumerate(tg_xs_plate_bot)
    ]
    v_bump_rim = [bm.verts.new(Vector((x, tail_sweep_y(x) + 0.005, 0.418))) for x in tg_xs_bot]
    v_bump_low = [bm.verts.new(Vector((x, tail_sweep_y(x) - 0.022, 0.376))) for x in tg_xs_bot]

    tg_rows = [
        v_glass_bot,
        v_hatch_lip,
        v_tail_crest,
        v_hatch_tuck,
        v_bump_shelf,
        v_bump_upper,
        v_plate_top,
        v_plate_bot,
        v_bump_rim,
        v_bump_low,
    ]
    for r in range(len(tg_rows) - 1):
        row_a = tg_rows[r]
        row_b = tg_rows[r + 1]
        for j in range(len(tg_xs_body) - 1):
            add_clean_quad(bm, row_a[j], row_a[j + 1], row_b[j + 1], row_b[j], 0)

    # Rounded 2-step Rear Bumper Corner Cheeks + Painted Lower Fangs flanking the diffuser
    for sign in (1.0, -1.0):
        flip = sign < 0
        r_ref = rear_corner_refs[sign]
        v_cr182 = r_ref["v_cr182"]
        v_bl = r_ref["v_bl"]
        v_sh = r_ref["v_sh"]
        v_cr = r_ref["v_cr"]
        v_uc = r_ref["v_uc"]
        v_rk = r_ref["v_rk"]
        v_sl = r_ref["v_sl"]
        v_in = r_ref["v_in"]

        col_idx = -1 if sign > 0 else 0
        v_gl_out = v_glass_bot[col_idx]
        v_hl_out = v_hatch_lip[col_idx]
        v_tc_out = v_tail_crest[col_idx]
        v_ht_out = v_hatch_tuck[col_idx]
        v_bs_out = v_bump_shelf[col_idx]
        v_bu_out = v_bump_upper[col_idx]
        v_pt_out = v_plate_top[col_idx]
        v_pb_out = v_plate_bot[col_idx]
        v_br_out = v_bump_rim[col_idx]
        v_bl_out = v_bump_low[col_idx]

        # Intermediate rounded corner rib wrapping smoothly from quarter haunch into tailgate & lower fang
        xm_sh = 0.50 * p_tail["hw_shoulder"] + 0.50 * 0.625
        xm_cr = 0.50 * p_tail["hw_crease"] + 0.50 * 0.625
        xm_ht = 0.50 * (0.60 * p_tail["hw_crease"] + 0.40 * p_tail["hw_undercut"]) + 0.50 * 0.625
        xm_bs = 0.50 * p_tail["hw_undercut"] + 0.50 * 0.625
        xm_rk = 0.56 * (p_tail["hw_rocker"] - 0.026) + 0.44 * 0.615
        xm_sl = 0.56 * (p_tail["hw_sill"] - 0.022) + 0.44 * 0.615

        vm_sh = bm.verts.new(Vector((sign * xm_sh, tail_sweep_y(xm_sh) - 0.015, 0.924)))
        vm_cr = bm.verts.new(Vector((sign * xm_cr, tail_sweep_y(xm_cr) + 0.008, 0.888)))
        vm_ht = bm.verts.new(Vector((sign * xm_ht, tail_sweep_y(xm_ht) - 0.005, 0.772)))
        vm_bs = bm.verts.new(Vector((sign * xm_bs, tail_sweep_y(xm_bs) + 0.012, 0.628)))
        vm_uc = bm.verts.new(Vector((sign * xm_bs, tail_sweep_y(xm_bs) + 0.014, 0.562)))
        vm_rk = bm.verts.new(Vector((sign * xm_rk, tail_sweep_y(xm_rk) + 0.005, 0.418)))
        vm_sl = bm.verts.new(Vector((sign * xm_sl, tail_sweep_y(xm_sl) - 0.006, 0.272)))

        # Painted lower bumper cheek wing tucked neatly down against diffuser edge (|x| = 0.615, z = 0.268)
        v_fang_top = v_br_out
        v_fang_bot = bm.verts.new(Vector((sign * 0.615, tail_sweep_y(0.615) - 0.010, 0.268)))
        v_fang_in = bm.verts.new(Vector((sign * 0.575, tail_sweep_y(0.575) - 0.065, 0.268)))

        # Outer quarter -> intermediate rounded rib
        add_clean_tri(bm, v_bl, v_gl_out, v_cr182, 0, flip=flip)
        add_clean_quad(bm, v_sh, vm_sh, v_gl_out, v_bl, 0, flip=flip)
        add_clean_quad(bm, v_cr, vm_cr, vm_sh, v_sh, 0, flip=flip)
        add_clean_quad(bm, v_cr, v_uc, vm_ht, vm_cr, 0, flip=flip)
        add_clean_quad(bm, v_uc, vm_bs, vm_ht, v_uc, 0, flip=flip) if False else None
        add_clean_tri(bm, v_uc, vm_bs, vm_ht, 0, flip=flip)
        add_clean_tri(bm, v_uc, vm_uc, vm_bs, 0, flip=flip)
        add_clean_quad(bm, v_rk, vm_rk, vm_uc, v_uc, 0, flip=flip) if False else None
        add_clean_tri(bm, v_uc, v_rk, vm_uc, 0, flip=flip)
        add_clean_tri(bm, v_rk, vm_rk, vm_uc, 0, flip=flip)
        add_clean_quad(bm, v_sl, vm_sl, vm_rk, v_rk, 0, flip=flip)
        # Under-bumper return panel sealing wheel well edge cleanly to lower fang
        add_clean_quad(bm, v_in, v_fang_in, vm_sl, v_sl, 0, flip=flip)

        # Intermediate rounded rib -> tailgate/bumper center column
        add_clean_quad(bm, vm_sh, v_hl_out, v_gl_out, vm_sh, 0, flip=flip) if False else None
        add_clean_tri(bm, vm_sh, v_hl_out, v_gl_out, 0, flip=flip)
        add_clean_quad(bm, vm_cr, v_tc_out, v_hl_out, vm_sh, 0, flip=flip)
        add_clean_quad(bm, vm_ht, v_ht_out, v_tc_out, vm_cr, 0, flip=flip)
        add_clean_quad(bm, vm_bs, v_bs_out, v_ht_out, vm_ht, 0, flip=flip)
        add_clean_quad(bm, vm_uc, v_bu_out, v_bs_out, vm_bs, 0, flip=flip)
        add_clean_tri(bm, vm_uc, v_pt_out, v_bu_out, 0, flip=flip)
        add_clean_tri(bm, vm_uc, v_pb_out, v_pt_out, 0, flip=flip)
        add_clean_quad(bm, vm_rk, v_br_out, v_pb_out, vm_uc, 0, flip=flip)
        add_clean_quad(bm, vm_sl, v_fang_bot, v_fang_top, vm_rk, 0, flip=flip)
        add_clean_tri(bm, v_fang_bot, v_bl_out, v_br_out, 0, flip=flip)
        add_clean_tri(bm, vm_sl, v_fang_in, v_fang_bot, 0, flip=flip)

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh(
        "CarBody_Main",
        bm,
        [mats["paint"], mats["gloss_black"]],
        parent=body_group,
        smooth_angle_deg=None,
    )

    # -----------------------------------------------------------------------
    # Articulated Front Doors (Door_FL_Pivot & Door_FR_Pivot) w/ Rising Crease & Mirrors
    # -----------------------------------------------------------------------
    door_y = [DOOR_FRONT_Y + 0.001, -0.40, -0.05, BPILLAR_Y - 0.001]
    for side_name, sign in [("Door_FL", 1.0), ("Door_FR", -1.0)]:
        flip = sign > 0
        hinge = Vector((sign * 0.855, DOOR_FRONT_Y + 0.002, 0.56))
        door_pivot = create_empty(side_name + "_Pivot", hinge, body_group)

        dbm = bmesh.new()
        dgrid = []
        for y in door_y:
            p = body_profile_at_y(y)
            pts = [
                Vector((sign * p["hw_rocker"], y, p["z_rocker"])) - hinge,
                Vector((sign * p["hw_undercut"], y, p["z_undercut"])) - hinge,
                Vector((sign * p["hw_crease"], y, p["z_crease"])) - hinge,
                Vector((sign * p["hw_shoulder"], y, p["z_shoulder"])) - hinge,
                Vector((sign * p["hw_crown"], y, p["z_belt"])) - hinge,
                Vector((sign * (p["hw_crown"] - 0.055), y, p["z_belt"] - 0.008)) - hinge,
                Vector((sign * (p["hw_rocker"] - 0.065), y, p["z_rocker"] + 0.010)) - hinge,
            ]
            dgrid.append([dbm.verts.new(pt) for pt in pts])

        for i in range(len(dgrid) - 1):
            for j in range(len(dgrid[i])):
                jn = (j + 1) % len(dgrid[i])
                add_clean_quad(
                    dbm,
                    dgrid[i][j],
                    dgrid[i][jn],
                    dgrid[i + 1][jn],
                    dgrid[i + 1][j],
                    1 if j >= 5 else 0,
                    flip=flip,
                )

        # Clean interior-only end-cap triangulation (prevents concave chord poking past undercut!)
        for end_idx, end_flip in [(0, sign < 0), (-1, sign > 0)]:
            r = dgrid[end_idx]
            add_clean_tri(dbm, r[0], r[1], r[6], 0, flip=end_flip)
            add_clean_tri(dbm, r[1], r[2], r[6], 0, flip=end_flip)
            add_clean_tri(dbm, r[2], r[5], r[6], 0, flip=end_flip)
            add_clean_tri(dbm, r[2], r[3], r[5], 0, flip=end_flip)
            add_clean_tri(dbm, r[3], r[4], r[5], 0, flip=end_flip)

        bmesh.ops.recalc_face_normals(dbm, faces=dbm.faces)
        link_mesh(side_name + "_Panel", dbm, [mats["paint"], mats["interior"]], parent=door_pivot, smooth_angle_deg=None)

        hbm = bmesh.new()
        add_sculpted_handle_geo(hbm, sign, 0.14, hinge_pt=hinge, outer_mat=0, pocket_mat=1)
        bmesh.ops.recalc_face_normals(hbm, faces=hbm.faces)
        link_mesh(side_name + "_Handle", hbm, [mats["paint"], mats["trim_dark"]], parent=door_pivot)

        # Front Door Glass (meets A-pillar & front quarter triangle edge-to-edge with ZERO gap!)
        gbm = bmesh.new()
        p_df = body_profile_at_y(DOOR_FRONT_Y)
        p_db = body_profile_at_y(BPILLAR_Y - 0.01)
        win_pts = [
            Vector((sign * (p_df["hw_crown"] - 0.045), DOOR_FRONT_Y, p_df["z_belt"] + 0.004)) - hinge,
            Vector((sign * (p_db["hw_crown"] - 0.045), BPILLAR_Y - 0.01, p_db["z_belt"] + 0.004)) - hinge,
            Vector((sign * 0.580, BPILLAR_Y - 0.01, 1.320)) - hinge,
            Vector((sign * 0.580, -0.225, 1.302)) - hinge,
            Vector((sign * 0.716, DOOR_FRONT_Y, 0.977)) - hinge,
        ]
        gv = [gbm.verts.new(pt) for pt in win_pts]
        add_clean_quad(gbm, gv[0], gv[1], gv[2], gv[4], 0, flip=(sign < 0))
        add_clean_tri(gbm, gv[4], gv[2], gv[3], 0, flip=(sign < 0))
        bmesh.ops.recalc_face_normals(gbm, faces=gbm.faces)
        link_mesh(side_name + "_Glass", gbm, mats["glass"], parent=door_pivot)

        # Sculpted Aerodynamic Gloss-Black Wing Mirror Housing + Recessed Mirror Glass + Swept Sail Arm
        mbm = bmesh.new()
        mirror_slices = [
            # (x_local, y_fwd, y_aft, z_bot, z_mid, z_top) relative to m_origin
            (-0.075, -0.052, 0.022, -0.028, 0.004, 0.036),
            (-0.020, -0.058, 0.030, -0.032, 0.005, 0.038),
            (0.042, -0.038, 0.036, -0.026, 0.005, 0.033),
            (0.084, -0.006, 0.038, -0.014, 0.004, 0.021),
        ]
        m_rings = []
        for lx, yf, ya, zb, zm, zt in mirror_slices:
            ym = 0.5 * (yf + ya) - 0.006
            prof_m = [
                (ym - 0.012, zb + 0.006),
                (yf, zm - 0.006),
                (yf + 0.008, zm + 0.012),
                (ym, zt),
                (ya, zt - 0.006),
                (ya, zb + 0.004),
            ]
            m_rings.append([mbm.verts.new(Vector((sign * lx, py, pz))) for py, pz in prof_m])
        m_cnt = len(m_rings[0])
        for i in range(len(m_rings) - 1):
            for j in range(m_cnt):
                jn = (j + 1) % m_cnt
                add_clean_quad(mbm, m_rings[i][j], m_rings[i + 1][j], m_rings[i + 1][jn], m_rings[i][jn], 0, flip=(sign < 0))
        for j in range(1, m_cnt - 1):
            add_clean_tri(mbm, m_rings[0][0], m_rings[0][j + 1], m_rings[0][j], 0, flip=(sign < 0))
            add_clean_tri(mbm, m_rings[-1][0], m_rings[-1][j], m_rings[-1][j + 1], 0, flip=(sign < 0))

        # Inset reflective chrome mirror lens on the rear face (mat_idx = 1)
        mg_pts = [
            Vector((sign * -0.056, 0.030, -0.016)),
            Vector((sign * 0.054, 0.040, -0.012)),
            Vector((sign * 0.062, 0.040, 0.014)),
            Vector((sign * -0.052, 0.028, 0.022)),
        ]
        mg_b = [Vector((p.x, p.y - 0.006, p.z)) for p in mg_pts]
        vmf = [mbm.verts.new(p) for p in mg_pts]
        vmb = [mbm.verts.new(p) for p in mg_b]
        add_clean_quad(mbm, vmf[0], vmf[1], vmf[2], vmf[3], 1, flip=(sign < 0))
        add_clean_quad(mbm, vmb[3], vmb[2], vmb[1], vmb[0], 1, flip=(sign < 0))
        for k in range(4):
            kn = (k + 1) % 4
            add_clean_quad(mbm, vmf[k], vmb[k], vmb[kn], vmf[kn], 0, flip=(sign < 0))

        # Slim LED turn indicator lens strip along outer leading edge of wing mirror (mat_idx = 2)
        led_pts = [
            Vector((sign * -0.020, -0.056, -0.003)),
            Vector((sign * 0.044, -0.038, -0.002)),
            Vector((sign * 0.086, -0.006, 0.000)),
            Vector((sign * 0.086, -0.002, 0.008)),
            Vector((sign * 0.044, -0.034, 0.007)),
            Vector((sign * -0.020, -0.052, 0.006)),
        ]
        led_b = [Vector((p.x - sign * 0.005, p.y + 0.008, p.z)) for p in led_pts]
        vlf = [mbm.verts.new(p) for p in led_pts]
        vlb = [mbm.verts.new(p) for p in led_b]
        for k in range(2):
            add_clean_quad(mbm, vlf[k], vlf[k + 1], vlf[4 - k], vlf[5 - k], 2, flip=(sign < 0))
            add_clean_quad(mbm, vlb[5 - k], vlb[4 - k], vlb[k + 1], vlb[k], 2, flip=(sign < 0))
        for k in range(6):
            kn = (k + 1) % 6
            add_clean_quad(mbm, vlf[k], vlb[k], vlb[kn], vlf[kn], 2, flip=(sign < 0))

        bmesh.ops.recalc_face_normals(mbm, faces=mbm.faces)
        mloc = Vector((sign * 0.878, -0.590, 0.964)) - hinge
        link_mesh(side_name + "_Mirror", mbm, [mats["gloss_black"], mats["chrome"], mats["amber_lamp"]], parent=door_pivot, location=mloc, smooth_angle_deg=32)

        # Swept-back sculpted aerodynamic mirror stalk & A-pillar sail base
        sbm = bmesh.new()
        stem_slices = [
            (0.732, -0.695, -0.575, 0.902, 0.972),
            (0.778, -0.660, -0.570, 0.916, 0.952),
            (0.835, -0.625, -0.568, 0.938, 0.962),
        ]
        s_rings = []
        for sx, yf, ya, zb, zt in stem_slices:
            pts_s = [
                Vector((sign * sx, yf, zb)),
                Vector((sign * sx, ya, zb)),
                Vector((sign * sx, ya, zt)),
                Vector((sign * sx, yf + 0.018, zt)),
            ]
            s_rings.append([sbm.verts.new(p - hinge) for p in pts_s])
        for i in range(len(s_rings) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(sbm, s_rings[i][j], s_rings[i + 1][j], s_rings[i + 1][jn], s_rings[i][jn], 0, flip=(sign < 0))
        add_clean_quad(sbm, s_rings[0][3], s_rings[0][2], s_rings[0][1], s_rings[0][0], 0, flip=(sign < 0))
        add_clean_quad(sbm, s_rings[-1][0], s_rings[-1][1], s_rings[-1][2], s_rings[-1][3], 0, flip=(sign < 0))
        bmesh.ops.recalc_face_normals(sbm, faces=sbm.faces)
        link_mesh(side_name + "_MirrorStem", sbm, mats["gloss_black"], parent=door_pivot)

    # -----------------------------------------------------------------------
    # Articulated Sleek Curved-Shutline Hood w/ Converging Twin V-Creases (HoodPivot -> Hood_Panel)
    # -----------------------------------------------------------------------
    hood_hinge = Vector((0.0, COWL_Y, 0.914))
    hood_pivot = create_empty("HoodPivot", hood_hinge, body_group)

    hbm = bmesh.new()
    hgrid = []
    hood_ts = [0.0, 0.18, 0.38, 0.60, 0.80, 1.0]  # 0.0 = curved front shutline, 1.0 = cowl
    for t_lng in hood_ts:
        rx = 0.37 * (1.0 - t_lng) + 0.42 * t_lng
        xs_row = [-0.56, -rx, -0.18, 0.0, 0.18, rx, 0.56]
        row = []
        for x in xs_row:
            y0 = hood_front_y_at(x)
            y = y0 * (1.0 - t_lng) + COWL_Y * t_lng
            z = deck_z_at(x, y)
            row.append(hbm.verts.new(Vector((x, y, z)) - hood_hinge))
        hgrid.append(row)
    for i in range(len(hgrid) - 1):
        for j in range(6):
            add_clean_quad(hbm, hgrid[i][j], hgrid[i][j + 1], hgrid[i + 1][j + 1], hgrid[i + 1][j], 0)
    bmesh.ops.recalc_face_normals(hbm, faces=hbm.faces)
    hood_mesh = link_mesh("Hood_Panel", hbm, mats["paint"], parent=hood_pivot, smooth_angle_deg=None)
    sol = hood_mesh.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol.thickness = 0.012
    sol.offset = -1.0

    # Front windshield wipers / cowl vents (flush ahead of windshield base)
    cv_bm = bmesh.new()
    for cx in (-0.28, 0.28):
        res = bmesh.ops.create_cube(cv_bm, size=1.0)
        bmesh.ops.scale(cv_bm, vec=(0.40, 0.040, 0.012), verts=res["verts"])
        bmesh.ops.translate(cv_bm, vec=(cx, -0.86, 0.908), verts=res["verts"])
    link_mesh("Cowl_WiperVents", cv_bm, mats["trim_dark"], parent=body_group)

    # -----------------------------------------------------------------------
    # Compact Hot Hatch Roofline, 54° A-Pillars & Integrated C/D-Pillars
    # -----------------------------------------------------------------------
    rbm = bmesh.new()
    # True hot-hatch roof holding height back to y=1.48 (~11% sleeker greenhouse above beltline)
    roof_rows_cfg = [
        (-0.225, 0.580, 1.332, 1.302),
        (0.060, 0.582, 1.358, 1.326),
        (0.340, 0.578, 1.356, 1.322),
        (0.660, 0.568, 1.344, 1.310),
        (0.960, 0.556, 1.322, 1.288),
        (1.240, 0.538, 1.292, 1.258),
        (1.480, 0.514, 1.256, 1.222),
    ]
    xs_u = [-1.0, -0.90, -0.45, 0.0, 0.45, 0.90, 1.0]
    rgrid = []
    for i_s, (y, x_edge, zc, ze) in enumerate(roof_rows_cfg):
        row = []
        for u in xs_u:
            x = u * x_edge
            y_adj = y - (0.030 * (1.0 - u * u) if i_s == 0 else 0.0)
            z = zc - (zc - ze) * (u * u)
            row.append(rbm.verts.new(Vector((x, y_adj, z))))
        rgrid.append(row)

    for i in range(len(rgrid) - 1):
        for j in range(len(xs_u) - 1):
            add_clean_quad(rbm, rgrid[i][j], rgrid[i][j + 1], rgrid[i + 1][j + 1], rgrid[i + 1][j], 0)

    # Clean Painted 54° A-Pillars welded edge-to-edge to wider curved windshield & front quarter window
    for sign in (1.0, -1.0):
        flip = sign < 0
        v_top_out = rgrid[0][-1] if sign > 0 else rgrid[0][0]
        v_top_in = rbm.verts.new(Vector((sign * 0.542, -0.225, 1.304)))
        v_cowl_out = rbm.verts.new(Vector((sign * 0.748, -0.875, 0.900)))
        v_cowl_in = rbm.verts.new(Vector((sign * 0.706, -0.875, 0.904)))
        add_clean_quad(rbm, v_cowl_out, v_cowl_in, v_top_in, v_top_out, 0, flip=(sign > 0))

        # Compact C/D-pillar + ascending painted quarter shoulder supporting 5-door vigia window
        p_088 = body_profile_at_y(DOOR_REAR_Y)
        p_100 = body_profile_at_y(1.00)
        p_130 = body_profile_at_y(1.30)
        p_136 = body_profile_at_y(1.36)
        p_184 = body_profile_at_y(1.84)
        v_roof_96 = rgrid[4][-1] if sign > 0 else rgrid[4][0]
        v_roof_124 = rgrid[5][-1] if sign > 0 else rgrid[5][0]
        v_roof_148 = rgrid[6][-1] if sign > 0 else rgrid[6][0]
        v_q_rd = rbm.verts.new(Vector((sign * (p_088["hw_crown"] - 0.016), DOOR_REAR_Y, p_088["z_belt"] - 0.002)))
        v_q_kink_bot = rbm.verts.new(Vector((sign * (p_100["hw_crown"] - 0.016), 1.00, p_100["z_belt"] - 0.002)))
        v_q_kink_top = rbm.verts.new(Vector((sign * (p_100["hw_crown"] - 0.048), 1.00, p_100["z_belt"] + 0.024)))
        v_q_vigia_tip = rbm.verts.new(Vector((sign * (p_130["hw_crown"] - 0.088), 1.30, p_130["z_belt"] + 0.088)))
        v_q_corner = rbm.verts.new(Vector((sign * (p_136["hw_crown"] - 0.018), 1.36, p_136["z_belt"] - 0.004)))
        p_162 = body_profile_at_y(1.62)
        v_d_mid_out = rbm.verts.new(Vector((sign * p_162["hw_crown"], 1.62, p_162["z_belt"] - 0.004)))
        v_d_bot_out = rbm.verts.new(Vector((sign * p_tail["hw_crown"], tail_sweep_y(p_tail["hw_crown"]), p_tail["z_belt"] - 0.016)))
        v_d_bot_in = rbm.verts.new(Vector((sign * 0.555, tail_sweep_y(0.555) - 0.088, 0.946)))

        v_upper_arch = rbm.verts.new(Vector((sign * 0.580, 1.18, 1.202)))
        v_mid_d = rbm.verts.new(Vector((sign * 0.582, 1.48, 1.130)))
        add_clean_tri(rbm, v_roof_96, v_upper_arch, v_roof_124, 0, flip=flip)
        add_clean_quad(rbm, v_roof_124, v_upper_arch, v_mid_d, v_roof_148, 0, flip=flip)
        # Ascending rear quarter shoulder kick cleanly framing lower edge of vigia glass
        add_clean_tri(rbm, v_q_rd, v_q_kink_bot, v_q_kink_top, 0, flip=flip)
        add_clean_quad(rbm, v_q_kink_bot, v_q_corner, v_q_vigia_tip, v_q_kink_top, 0, flip=flip)
        add_clean_quad(rbm, v_q_vigia_tip, v_q_corner, v_d_mid_out, v_upper_arch, 0, flip=flip)
        add_clean_tri(rbm, v_upper_arch, v_d_mid_out, v_mid_d, 0, flip=flip)
        add_clean_tri(rbm, v_mid_d, v_d_mid_out, v_d_bot_out, 0, flip=flip)
        add_clean_quad(rbm, v_roof_148, v_mid_d, v_d_bot_out, v_d_bot_in, 0, flip=flip)

    bmesh.ops.recalc_face_normals(rbm, faces=rbm.faces)
    roof_obj = link_mesh("Roof_And_Pillars", rbm, mats["paint"], parent=body_group, smooth_angle_deg=None)
    sol_r = roof_obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol_r.thickness = 0.016
    sol_r.offset = -1.0

    # Gloss-Black Roof Shark-Fin Antenna seated cleanly on compact roof
    ant_bm = bmesh.new()
    fin = [
        Vector((-0.022, 1.12, 1.304)),
        Vector((0.022, 1.12, 1.304)),
        Vector((0.022, 1.30, 1.282)),
        Vector((-0.022, 1.30, 1.282)),
        Vector((-0.007, 1.28, 1.364)),
        Vector((0.007, 1.28, 1.364)),
    ]
    av = [ant_bm.verts.new(v) for v in fin]
    ant_bm.faces.new((av[0], av[1], av[5], av[4]))
    ant_bm.faces.new((av[1], av[2], av[5]))
    ant_bm.faces.new((av[0], av[4], av[3]))
    ant_bm.faces.new((av[2], av[3], av[4], av[5]))
    bmesh.ops.recalc_face_normals(ant_bm, faces=ant_bm.faces)
    link_mesh("Roof_SharkFinAntenna", ant_bm, mats["gloss_black"], parent=body_group)

    # Full-Width Curved 54° Windshield + Flush Front Quarter Corners + Continuous Hatch Rear Glass
    wg_bm = bmesh.new()
    ws_bot = [
        wg_bm.verts.new(Vector((-0.708, -0.875, 0.904))),
        wg_bm.verts.new(Vector((-0.354, -0.896, 0.916))),
        wg_bm.verts.new(Vector((0.0, -0.908, 0.922))),
        wg_bm.verts.new(Vector((0.354, -0.896, 0.916))),
        wg_bm.verts.new(Vector((0.708, -0.875, 0.904))),
    ]
    ws_top = [
        wg_bm.verts.new(Vector((-0.544, -0.225, 1.304))),
        wg_bm.verts.new(Vector((-0.272, -0.246, 1.322))),
        wg_bm.verts.new(Vector((0.0, -0.256, 1.332))),
        wg_bm.verts.new(Vector((0.272, -0.246, 1.322))),
        wg_bm.verts.new(Vector((0.544, -0.225, 1.304))),
    ]
    for j in range(4):
        add_clean_quad(wg_bm, ws_bot[j], ws_bot[j + 1], ws_top[j + 1], ws_top[j], 0)

    # Flush smoked front corner quarter glass sealing A-pillar base directly into front door glass
    p_df_g = body_profile_at_y(DOOR_FRONT_Y)
    for sign in (1.0, -1.0):
        flip = sign < 0
        v_q_cowl = wg_bm.verts.new(Vector((sign * 0.746, -0.875, 0.900)))
        v_q_door = wg_bm.verts.new(Vector((sign * (p_df_g["hw_crown"] - 0.045), DOOR_FRONT_Y, p_df_g["z_belt"] + 0.004)))
        v_q_ap = wg_bm.verts.new(Vector((sign * 0.716, DOOR_FRONT_Y, 0.977)))
        add_clean_tri(wg_bm, v_q_cowl, v_q_door, v_q_ap, 0, flip=flip)

    # Steep continuous rear hatch glass (y=1.480 -> tailgate crease matching v_glass_bot 1-to-1)
    hg_top = [
        wg_bm.verts.new(Vector((-0.514, 1.480, 1.222))),
        wg_bm.verts.new(Vector((0.0, 1.480, 1.256))),
        wg_bm.verts.new(Vector((0.514, 1.480, 1.222))),
    ]
    hg_bot = [
        wg_bm.verts.new(Vector((-0.555, tail_sweep_y(0.555) - 0.088, 0.946))),
        wg_bm.verts.new(Vector((0.0, tail_sweep_y(0.0) - 0.088, 0.946))),
        wg_bm.verts.new(Vector((0.555, tail_sweep_y(0.555) - 0.088, 0.946))),
    ]
    add_clean_quad(wg_bm, hg_top[0], hg_top[1], hg_bot[1], hg_bot[0], 0)
    add_clean_quad(wg_bm, hg_top[1], hg_top[2], hg_bot[2], hg_bot[1], 0)

    # Side rear door glass + ascending 5-door C-pillar quarter vigia window
    for sign in (1.0, -1.0):
        flip = sign < 0
        p_030 = body_profile_at_y(BPILLAR_Y)
        p_088 = body_profile_at_y(DOOR_REAR_Y)
        p_100 = body_profile_at_y(1.00)
        p_130 = body_profile_at_y(1.30)
        v_rb0 = wg_bm.verts.new(Vector((sign * (p_030["hw_crown"] - 0.045), BPILLAR_Y, p_030["z_belt"] + 0.004)))
        v_rb1 = wg_bm.verts.new(Vector((sign * (p_088["hw_crown"] - 0.040), DOOR_REAR_Y, p_088["z_belt"] + 0.006)))
        v_rb_kink = wg_bm.verts.new(Vector((sign * (p_100["hw_crown"] - 0.048), 1.00, p_100["z_belt"] + 0.024)))
        v_rb2 = wg_bm.verts.new(Vector((sign * (p_130["hw_crown"] - 0.088), 1.30, p_130["z_belt"] + 0.088)))
        v_rt2 = wg_bm.verts.new(Vector((sign * 0.580, 1.18, 1.202)))
        v_rt1 = wg_bm.verts.new(Vector((sign * 0.556, 0.96, 1.288)))
        v_rt0 = wg_bm.verts.new(Vector((sign * 0.580, BPILLAR_Y, 1.322)))
        add_clean_quad(wg_bm, v_rb0, v_rb1, v_rt1, v_rt0, 0, flip=flip)
        add_clean_quad(wg_bm, v_rb1, v_rb_kink, v_rt2, v_rt1, 0, flip=flip)
        add_clean_tri(wg_bm, v_rb_kink, v_rb2, v_rt2, 0, flip=flip)

    bmesh.ops.recalc_face_normals(wg_bm, faces=wg_bm.faces)
    link_mesh("Windshield_And_Glass", wg_bm, mats["glass"], parent=body_group, smooth_angle_deg=30)

    # Sculpted two-piece rear hatch wiper (pivot hub + tapered arm & blade) seated flush on glass
    rw_bm = bmesh.new()
    rw_hub = bmesh.ops.create_cone(rw_bm, cap_ends=True, segments=10, radius1=0.016, radius2=0.014, depth=0.022)
    bmesh.ops.rotate(rw_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(60), 3, "X"), verts=rw_hub["verts"])
    bmesh.ops.translate(rw_bm, vec=(0.0, tail_sweep_y(0.0) - 0.080, 0.958), verts=rw_hub["verts"])
    rw_arm = bmesh.ops.create_cube(rw_bm, size=1.0)
    bmesh.ops.scale(rw_bm, vec=(0.255, 0.014, 0.016), verts=rw_arm["verts"])
    bmesh.ops.rotate(rw_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-6), 3, "Y"), verts=rw_arm["verts"])
    bmesh.ops.translate(rw_bm, vec=(-0.115, tail_sweep_y(0.0) - 0.084, 0.968), verts=rw_arm["verts"])
    rw_blade = bmesh.ops.create_cube(rw_bm, size=1.0)
    bmesh.ops.scale(rw_bm, vec=(0.220, 0.010, 0.011), verts=rw_blade["verts"])
    bmesh.ops.rotate(rw_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-6), 3, "Y"), verts=rw_blade["verts"])
    bmesh.ops.translate(rw_bm, vec=(-0.155, tail_sweep_y(0.0) - 0.085, 0.974), verts=rw_blade["verts"])
    bmesh.ops.recalc_face_normals(rw_bm, faces=rw_bm.faces)
    link_mesh("RearHatch_Wiper", rw_bm, mats["trim_dark"], parent=body_group)

    # Gloss-Black Window Frames, B-Pillar & C-Pillar Blackout Divider
    def add_trim_tube(name, points, radius=0.011, mat=mats["gloss_black"]):
        tbm = bmesh.new()
        segs = 4
        ring_starts = []
        ring_ends = []
        for idx in range(len(points) - 1):
            p0 = Vector(points[idx])
            p1 = Vector(points[idx + 1])
            seg = p1 - p0
            if seg.length < 1e-5:
                continue
            quat = seg.normalized().to_track_quat("Z", "Y")
            r0 = [
                tbm.verts.new(p0 + (quat @ Vector((radius * math.cos(2 * math.pi * k / segs), radius * math.sin(2 * math.pi * k / segs), 0))))
                for k in range(segs)
            ]
            r1 = [
                tbm.verts.new(p1 + (quat @ Vector((radius * math.cos(2 * math.pi * k / segs), radius * math.sin(2 * math.pi * k / segs), 0))))
                for k in range(segs)
            ]
            ring_starts.append(r0)
            ring_ends.append(r1)
            for k in range(segs):
                kn = (k + 1) % segs
                tbm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
        if ring_starts:
            tbm.faces.new(list(reversed(ring_starts[0])))
            tbm.faces.new(ring_ends[-1])
        bmesh.ops.recalc_face_normals(tbm, faces=tbm.faces)
        return link_mesh(name, tbm, mat, parent=body_group)

    add_trim_tube(
        "Trim_Windshield",
        [
            (-0.708, -0.875, 0.904),
            (-0.544, -0.225, 1.304),
            (-0.272, -0.246, 1.322),
            (0.0, -0.256, 1.332),
            (0.272, -0.246, 1.322),
            (0.544, -0.225, 1.304),
            (0.708, -0.875, 0.904),
        ],
        radius=0.007,
    )

    add_trim_tube(
        "Trim_RearHatchGlass",
        [
            (-0.555, tail_sweep_y(0.555) - 0.088, 0.946),
            (-0.514, 1.480, 1.222),
            (0.0, 1.480, 1.256),
            (0.514, 1.480, 1.222),
            (0.555, tail_sweep_y(0.555) - 0.088, 0.946),
        ],
        radius=0.008,
    )

    for s_name, sign in [("L", 1.0), ("R", -1.0)]:
        flip = sign < 0
        p_df = body_profile_at_y(DOOR_FRONT_Y)
        p_bp = body_profile_at_y(BPILLAR_Y)
        p_088 = body_profile_at_y(DOOR_REAR_Y)
        p_100 = body_profile_at_y(1.00)
        p_130 = body_profile_at_y(1.30)
        add_trim_tube(
            f"Trim_WindowFrame_{s_name}",
            [
                (sign * 0.748, -0.875, 0.900),
                (sign * 0.716, DOOR_FRONT_Y, 0.977),
                (sign * 0.580, -0.225, 1.302),
                (sign * 0.580, BPILLAR_Y, 1.322),
                (sign * 0.556, 0.96, 1.288),
                (sign * 0.580, 1.18, 1.202),
                (sign * (p_130["hw_crown"] - 0.088), 1.30, p_130["z_belt"] + 0.088),
                (sign * (p_100["hw_crown"] - 0.048), 1.00, p_100["z_belt"] + 0.024),
                (sign * (p_088["hw_crown"] - 0.040), DOOR_REAR_Y, p_088["z_belt"] + 0.006),
                (sign * (p_bp["hw_crown"] - 0.045), BPILLAR_Y, p_bp["z_belt"] + 0.004),
                (sign * (p_df["hw_crown"] - 0.045), DOOR_FRONT_Y, p_df["z_belt"] + 0.004),
                (sign * 0.748, -0.875, 0.900),
            ],
            radius=0.008,
        )

        # Helper building flush tumblehome-matched gloss-black pillar panels outside the smoked glass
        def build_flush_pillar(bm_p, y_b_fwd, y_b_aft, x_b, z_b, y_t_fwd, y_t_aft, x_t, z_t):
            b_ring = [
                bm_p.verts.new(Vector((sign * (x_b - 0.010), y_b_fwd, z_b))),
                bm_p.verts.new(Vector((sign * (x_b + 0.007), y_b_fwd, z_b))),
                bm_p.verts.new(Vector((sign * (x_b + 0.007), y_b_aft, z_b))),
                bm_p.verts.new(Vector((sign * (x_b - 0.010), y_b_aft, z_b))),
            ]
            t_ring = [
                bm_p.verts.new(Vector((sign * (x_t - 0.010), y_t_fwd, z_t))),
                bm_p.verts.new(Vector((sign * (x_t + 0.007), y_t_fwd, z_t))),
                bm_p.verts.new(Vector((sign * (x_t + 0.007), y_t_aft, z_t))),
                bm_p.verts.new(Vector((sign * (x_t - 0.010), y_t_aft, z_t))),
            ]
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(bm_p, b_ring[j], b_ring[jn], t_ring[jn], t_ring[j], 0, flip=flip)
            add_clean_quad(bm_p, b_ring[3], b_ring[2], b_ring[1], b_ring[0], 0, flip=flip)
            add_clean_quad(bm_p, t_ring[0], t_ring[1], t_ring[2], t_ring[3], 0, flip=flip)

        # Wide gloss-black B-pillar (#111318) flush along exact side glass tumblehome
        bp_bm = bmesh.new()
        build_flush_pillar(
            bp_bm,
            BPILLAR_Y - 0.048, BPILLAR_Y + 0.048, p_bp["hw_crown"] - 0.042, p_bp["z_belt"] - 0.002,
            BPILLAR_Y - 0.042, BPILLAR_Y + 0.042, 0.580, 1.322,
        )
        bmesh.ops.recalc_face_normals(bp_bm, faces=bp_bm.faces)
        link_mesh(f"Trim_BPillar_{s_name}", bp_bm, mats["gloss_black"], parent=body_group)

        # Gloss-black C-pillar door-divider bar + rear vigia corner garnish (#111318)
        cp_bm = bmesh.new()
        build_flush_pillar(
            cp_bm,
            0.935, 0.985, p_100["hw_crown"] - 0.044, p_100["z_belt"] + 0.016,
            0.945, 0.995, 0.558, 1.286,
        )
        # Sleek gloss-black triangular rear vigia corner finisher tucked cleanly at rear of quarter window
        vg_f = [
            cp_bm.verts.new(Vector((sign * (p_130["hw_crown"] - 0.088), 1.30, p_130["z_belt"] + 0.088))),
            cp_bm.verts.new(Vector((sign * (p_130["hw_crown"] - 0.068), 1.32, p_130["z_belt"] + 0.078))),
            cp_bm.verts.new(Vector((sign * 0.580, 1.18, 1.202))),
        ]
        vg_in = [cp_bm.verts.new(Vector((v.co.x - sign * 0.012, v.co.y, v.co.z))) for v in vg_f]
        add_clean_tri(cp_bm, vg_f[0], vg_f[1], vg_f[2], 0, flip=flip)
        add_clean_tri(cp_bm, vg_in[2], vg_in[1], vg_in[0], 0, flip=flip)
        for k in range(3):
            kn = (k + 1) % 3
            add_clean_quad(cp_bm, vg_f[k], vg_in[k], vg_in[kn], vg_f[kn], 0, flip=flip)
        bmesh.ops.recalc_face_normals(cp_bm, faces=cp_bm.faces)
        link_mesh(f"Trim_CPillarDivider_{s_name}", cp_bm, mats["gloss_black"], parent=body_group)

        # Crisp gloss-black lower beltline weatherstrip moulding hugging side glass & door sill top
        belt_bm = bmesh.new()
        belt_stations = [
            (-0.748, 0.000),
            (-0.40, 0.000),
            (-0.05, 0.000),
            (0.30, 0.000),
            (0.60, 0.000),
            (0.88, 0.003),
            (1.00, 0.022),
            (1.15, 0.054),
            (1.30, 0.086),
        ]
        belt_rings = []
        for by, z_lift in belt_stations:
            pb = body_profile_at_y(by)
            x_out = pb["hw_crown"] - 0.024 - 0.044 * smoothstep(0.95, 1.30, by)
            x_in = x_out - 0.026
            zb = pb["z_belt"] + z_lift - 0.002
            zt = zb + 0.017
            pts_b = [
                Vector((sign * x_in, by, zb)),
                Vector((sign * x_out, by, zb)),
                Vector((sign * (x_out - 0.004), by, zt)),
                Vector((sign * x_in, by, zt)),
            ]
            belt_rings.append([belt_bm.verts.new(pt) for pt in pts_b])
        for i in range(len(belt_rings) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(belt_bm, belt_rings[i][j], belt_rings[i + 1][j], belt_rings[i + 1][jn], belt_rings[i][jn], 0, flip=flip)
        add_clean_quad(belt_bm, belt_rings[0][3], belt_rings[0][2], belt_rings[0][1], belt_rings[0][0], 0, flip=flip)
        add_clean_quad(belt_bm, belt_rings[-1][0], belt_rings[-1][1], belt_rings[-1][2], belt_rings[-1][3], 0, flip=flip)
        bmesh.ops.recalc_face_normals(belt_bm, faces=belt_bm.faces)
        link_mesh(f"Trim_Beltline_{s_name}", belt_bm, mats["gloss_black"], parent=body_group)

    # -----------------------------------------------------------------------
    # Signature N-Performance Gloss-Black (#111318) Aero Roof Spoiler w/ Center
    # Airflow Notch, Side D-Pillar Winglets & Iconic Inverted-Triangle 3rd Brake Light
    # -----------------------------------------------------------------------
    sp_bm = bmesh.new()
    sp_xs = [-0.552, -0.445, -0.220, -0.075, 0.0, 0.075, 0.220, 0.445, 0.552]
    sp_rings = []
    for x in sp_xs:
        u = abs(x) / 0.552
        center_notch = -0.024 * (1.0 - smoothstep(0.0, 0.14, abs(x)))
        y_lead = 1.442 + 0.024 * u * u
        y_trail = 1.768 - 0.044 * u * u + center_notch
        z_lead = 1.254 - 0.036 * u * u
        z_trail = 1.282 - 0.038 * u * u - 0.008 * (1.0 - smoothstep(0.0, 0.14, abs(x)))
        gurney = 0.011 * smoothstep(0.08, 0.42, abs(x))
        prof = [
            (y_lead, z_lead - 0.012),
            (y_lead, z_lead + 0.018),
            (y_trail - 0.068, z_trail + 0.006),
            (y_trail, z_trail + 0.007 + gurney),
            (y_trail, z_trail - 0.010),
            (y_trail - 0.074, z_trail - 0.018),
        ]
        sp_rings.append([sp_bm.verts.new(Vector((x, py, pz))) for py, pz in prof])
    p_cnt = len(sp_rings[0])
    for i in range(len(sp_rings) - 1):
        for j in range(p_cnt):
            jn = (j + 1) % p_cnt
            add_clean_quad(sp_bm, sp_rings[i][j], sp_rings[i + 1][j], sp_rings[i + 1][jn], sp_rings[i][jn], 0)
    for j in range(1, p_cnt - 1):
        sp_bm.faces.new((sp_rings[0][0], sp_rings[0][j + 1], sp_rings[0][j]))
        sp_bm.faces.new((sp_rings[-1][0], sp_rings[-1][j], sp_rings[-1][j + 1]))

    # Center trapezoidal triangular-brake-lamp housing pod under spoiler notch
    pod_f = [
        sp_bm.verts.new(Vector((-0.058, 1.724, 1.268))),
        sp_bm.verts.new(Vector((0.058, 1.724, 1.268))),
        sp_bm.verts.new(Vector((0.018, 1.710, 1.212))),
        sp_bm.verts.new(Vector((-0.018, 1.710, 1.212))),
    ]
    pod_b = [sp_bm.verts.new(Vector((v.co.x * 0.96, v.co.y - 0.065, v.co.z))) for v in pod_f]
    add_clean_quad(sp_bm, pod_f[0], pod_f[1], pod_f[2], pod_f[3], 0)
    add_clean_quad(sp_bm, pod_b[3], pod_b[2], pod_b[1], pod_b[0], 0)
    for k in range(4):
        kn = (k + 1) % 4
        add_clean_quad(sp_bm, pod_f[k], pod_b[k], pod_b[kn], pod_f[kn], 0)

    # Sculpted gloss-black side aero winglets framing upper & side edges of rear glass
    for sign in (1.0, -1.0):
        flip = sign < 0
        fin_slices = [
            (sign * 0.495, sign * 0.556, 1.468, 1.718, 1.240),
            (sign * 0.508, sign * 0.550, 1.564, 1.682, 1.146),
            (sign * 0.532, sign * 0.558, 1.658, 1.692, 1.046),
        ]
        f_rings = []
        for xi, xo, yf, ya, zv in fin_slices:
            pts = [
                Vector((xi, yf, zv)),
                Vector((xo, yf, zv + 0.004)),
                Vector((xo, ya, zv + 0.002)),
                Vector((xi, ya, zv - 0.002)),
            ]
            f_rings.append([sp_bm.verts.new(p) for p in pts])
        for i in range(len(f_rings) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(sp_bm, f_rings[i][j], f_rings[i + 1][j], f_rings[i + 1][jn], f_rings[i][jn], 0, flip=flip)
        add_clean_quad(sp_bm, f_rings[0][3], f_rings[0][2], f_rings[0][1], f_rings[0][0], 0, flip=flip)
        add_clean_quad(sp_bm, f_rings[-1][0], f_rings[-1][1], f_rings[-1][2], f_rings[-1][3], 0, flip=flip)

    bmesh.ops.recalc_face_normals(sp_bm, faces=sp_bm.faces)
    link_mesh("RearSpoiler_Wing", sp_bm, mats["gloss_black"], parent=body_group, smooth_angle_deg=30)

    # Iconic i30 N inverted-triangle red LED Third Brake Light recessed inside spoiler center pod
    brk3_bm = bmesh.new()
    tri_f = [
        brk3_bm.verts.new(Vector((-0.044, 1.727, 1.262))),
        brk3_bm.verts.new(Vector((0.044, 1.727, 1.262))),
        brk3_bm.verts.new(Vector((0.0, 1.714, 1.218))),
    ]
    tri_b = [brk3_bm.verts.new(Vector((v.co.x, v.co.y - 0.014, v.co.z))) for v in tri_f]
    add_clean_tri(brk3_bm, tri_f[0], tri_f[1], tri_f[2], 0)
    add_clean_tri(brk3_bm, tri_b[2], tri_b[1], tri_b[0], 0)
    for k in range(3):
        kn = (k + 1) % 3
        add_clean_quad(brk3_bm, tri_f[k], tri_b[k], tri_b[kn], tri_f[kn], 0)
    bmesh.ops.recalc_face_normals(brk3_bm, faces=brk3_bm.faces)
    link_mesh("RearSpoiler_ThirdBrake", brk3_bm, mats["taillight_lamp"], parent=body_group)

    # -----------------------------------------------------------------------
    # Signature i30 N Cascading Hexagonal Front Grille (Dense 3D Honeycomb Mesh),
    # Sculpted Chrome Emblem + Red/Chrome "N" Badge, Aggressive Air Curtains w/
    # Outer Aero Slots, Triple Cube LED Projectors w/ Sharp Hockey-Stick DRLs,
    # Exposed Front-Mount Intercooler & Two-Tier Aero Splitter w/ Dive Winglets
    # -----------------------------------------------------------------------
    gr_bm = bmesh.new()
    hex_pts = [
        (-0.370, 0.634),
        (0.370, 0.634),
        (0.478, 0.495),
        (0.365, 0.302),
        (-0.365, 0.302),
        (-0.478, 0.495),
    ]

    def hex_half_w_at_z(z):
        if z >= 0.495:
            t = max(0.0, min(1.0, (z - 0.495) / (0.634 - 0.495)))
            return 0.478 * (1.0 - t) + 0.370 * t
        t = max(0.0, min(1.0, (z - 0.302) / (0.495 - 0.302)))
        return 0.365 * (1.0 - t) + 0.478 * t

    # Solid matte-black backing plate (mat_idx = 0)
    g_verts = [gr_bm.verts.new(Vector((px, nose_sweep_y(px) + 0.032, pz))) for px, pz in hex_pts]
    f_gback = gr_bm.faces.new(list(reversed(g_verts)))
    f_gback.material_index = 0

    # Bold sculpted 2-step gloss-black chamfered hexagonal cascading bezel (mat_idx = 1)
    gz_cx, gz_cz = 0.0, 0.472
    g_outer_rim = []
    g_out = []
    g_in = []
    for px, pz in hex_pts:
        dx, dz = px - gz_cx, pz - gz_cz
        sgn_x = 1.0 if dx > 0 else -1.0
        z_off = 0.007 if dz > 0 else -0.015
        y_base = nose_sweep_y(px)
        g_outer_rim.append(gr_bm.verts.new(Vector((px + 0.022 * sgn_x, y_base + 0.008, pz + z_off * 1.1))))
        g_out.append(gr_bm.verts.new(Vector((px + 0.014 * sgn_x, y_base + 0.003, pz + z_off))))
        g_in.append(gr_bm.verts.new(Vector((px, y_base + 0.017, pz))))
    for k in range(len(hex_pts)):
        kn = (k + 1) % len(hex_pts)
        add_clean_quad(gr_bm, g_outer_rim[k], g_out[k], g_out[kn], g_outer_rim[kn], 1)
        add_clean_quad(gr_bm, g_out[k], g_in[k], g_in[kn], g_out[kn], 1)
        add_clean_quad(gr_bm, g_in[k], g_verts[k], g_verts[kn], g_in[kn], 1)

    # Sculpted beveled gloss-black center bumper bar across grille waist
    bar_hw = hex_half_w_at_z(0.452) - 0.006
    bar_xs = [-bar_hw, -0.34, -0.18, 0.0, 0.18, 0.34, bar_hw]
    bar_prof = [
        (0.030, 0.433),
        (0.011, 0.434),
        (0.006, 0.444),
        (0.006, 0.462),
        (0.011, 0.470),
        (0.030, 0.471),
    ]
    bar_grid = [
        [gr_bm.verts.new(Vector((bx, nose_sweep_y(bx) + dy, bz))) for dy, bz in bar_prof]
        for bx in bar_xs
    ]
    for i in range(len(bar_grid) - 1):
        for j in range(len(bar_prof)):
            jn = (j + 1) % len(bar_prof)
            add_clean_quad(gr_bm, bar_grid[i][j], bar_grid[i][jn], bar_grid[i + 1][jn], bar_grid[i + 1][j], 1)
    for end_idx, end_flip in [(0, True), (-1, False)]:
        r = bar_grid[end_idx]
        for j in range(1, len(r) - 1):
            add_clean_tri(gr_bm, r[0], r[j], r[j + 1], 1, flip=end_flip)

    # Dense 3D hexagonal honeycomb mesh relief clipped strictly inside grille perimeter
    def add_curved_grille_rib(x0, z0, x1, z1, thick_z=0.0068, y_front_off=0.018, y_back_off=0.031, mat_i=0):
        segs_r = max(1, int(abs(x1 - x0) / 0.11) + 1)
        dx_r = x1 - x0
        dz_r = z1 - z0
        ln_r = math.hypot(dx_r, dz_r)
        if ln_r < 1e-5:
            return
        nx_r = -dz_r / ln_r * (thick_z * 0.5)
        nz_r = dx_r / ln_r * (thick_z * 0.5)
        rings_r = []
        for s in range(segs_r + 1):
            t = s / segs_r
            px = x0 + dx_r * t
            pz = z0 + dz_r * t
            y_f = nose_sweep_y(px) + y_front_off
            y_b = nose_sweep_y(px) + y_back_off
            rings_r.append([
                gr_bm.verts.new(Vector((px - nx_r, y_b, pz - nz_r))),
                gr_bm.verts.new(Vector((px - nx_r, y_f, pz - nz_r))),
                gr_bm.verts.new(Vector((px + nx_r, y_f, pz + nz_r))),
                gr_bm.verts.new(Vector((px + nx_r, y_b, pz + nz_r))),
            ])
        for i in range(len(rings_r) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(gr_bm, rings_r[i][j], rings_r[i][jn], rings_r[i + 1][jn], rings_r[i + 1][j], mat_i)
        add_clean_quad(gr_bm, rings_r[0][3], rings_r[0][2], rings_r[0][1], rings_r[0][0], mat_i)
        add_clean_quad(gr_bm, rings_r[-1][0], rings_r[-1][1], rings_r[-1][2], rings_r[-1][3], mat_i)

    hc_rows = [0.318, 0.343, 0.368, 0.393, 0.418, 0.484, 0.509, 0.534, 0.559, 0.584, 0.609, 0.628]
    for z_r in hc_rows:
        hw_r = hex_half_w_at_z(z_r) - 0.011
        add_curved_grille_rib(-hw_r, z_r, hw_r, z_r, thick_z=0.0058, y_front_off=0.018, y_back_off=0.031, mat_i=0)

    for band_list in [
        (0.318, 0.343, 0.368, 0.393, 0.418),
        (0.484, 0.509, 0.534, 0.559, 0.584, 0.609, 0.628),
    ]:
        for r_idx in range(len(band_list) - 1):
            za, zb = band_list[r_idx], band_list[r_idx + 1]
            hw_lim = min(hex_half_w_at_z(za), hex_half_w_at_z(zb)) - 0.012
            step = 0.046
            offset = (r_idx % 2) * (step * 0.5)
            x_cur = -0.44 + offset
            while x_cur < 0.44:
                xa = x_cur
                xb = x_cur + step * 0.5
                xc = x_cur + step
                if abs(xa) <= hw_lim and abs(xb) <= hw_lim:
                    add_curved_grille_rib(xa, za, xb, zb, thick_z=0.0055, y_front_off=0.018, y_back_off=0.031, mat_i=0)
                if abs(xb) <= hw_lim and abs(xc) <= hw_lim:
                    add_curved_grille_rib(xb, zb, xc, za, thick_z=0.0055, y_front_off=0.018, y_back_off=0.031, mat_i=0)
                x_cur += step

    bmesh.ops.recalc_face_normals(gr_bm, faces=gr_bm.faces)
    link_mesh(
        "FrontGrille_Backing",
        gr_bm,
        [mats["tail_matte_black"], mats["gloss_black"]],
        parent=body_group,
    )

    # Clean Gloss-Black Oval Emblem Pad + N Badge Plinth
    em_bg_bm = bmesh.new()
    em_cx, em_cz = 0.0, 0.568
    em_rx, em_rz = 0.074, 0.034
    em_segs = 16
    eb_f = []
    eb_b = []
    for k in range(em_segs):
        ang = 2.0 * math.pi * k / em_segs
        px = em_cx + em_rx * math.cos(ang)
        pz = em_cz + em_rz * math.sin(ang)
        eb_f.append(em_bg_bm.verts.new(Vector((px, nose_sweep_y(px) + 0.005, pz))))
        eb_b.append(em_bg_bm.verts.new(Vector((px * 1.06, nose_sweep_y(px) + 0.018, pz))))
    em_bg_bm.faces.new(list(reversed(eb_f)))
    em_bg_bm.faces.new(eb_b)
    for k in range(em_segs):
        kn = (k + 1) % em_segs
        add_clean_quad(em_bg_bm, eb_f[k], eb_b[k], eb_b[kn], eb_f[kn], 0)

    # Gloss-black rectangular plinth behind upper-left "N" grille badge (x=-0.278, z=0.580)
    nx_c, nz_c = -0.278, 0.580
    ny_c = nose_sweep_y(nx_c) + 0.010
    n_pad = bmesh.ops.create_cube(em_bg_bm, size=1.0)
    bmesh.ops.scale(em_bg_bm, vec=(0.068, 0.014, 0.030), verts=n_pad["verts"])
    bmesh.ops.translate(em_bg_bm, vec=(nx_c, ny_c + 0.006, nz_c), verts=n_pad["verts"])

    bmesh.ops.recalc_face_normals(em_bg_bm, faces=em_bg_bm.faces)
    link_mesh("Trim_GrilleBezel", em_bg_bm, mats["gloss_black"], parent=body_group)

    emb_bm = bmesh.new()
    # Clean chamfered chrome outer oval ring
    rx_out, rz_out = 0.069, 0.030
    rx_in, rz_in = 0.056, 0.021
    v_of, v_ob, v_if, v_ib = [], [], [], []
    for k in range(em_segs):
        ang = 2.0 * math.pi * k / em_segs
        ca, sa = math.cos(ang), math.sin(ang)
        xo, zo = rx_out * ca, em_cz + rz_out * sa
        xi, zi = rx_in * ca, em_cz + rz_in * sa
        yf_o = nose_sweep_y(xo) - 0.002
        yb_o = nose_sweep_y(xo) + 0.007
        v_of.append(emb_bm.verts.new(Vector((xo, yf_o, zo))))
        v_ob.append(emb_bm.verts.new(Vector((xo, yb_o, zo))))
        v_if.append(emb_bm.verts.new(Vector((xi, yf_o, zi))))
        v_ib.append(emb_bm.verts.new(Vector((xi, yb_o, zi))))
    for k in range(em_segs):
        kn = (k + 1) % em_segs
        add_clean_quad(emb_bm, v_of[k], v_if[k], v_if[kn], v_of[kn], 0)
        add_clean_quad(emb_bm, v_ob[k], v_of[k], v_of[kn], v_ob[kn], 0)
        add_clean_quad(emb_bm, v_if[k], v_ib[k], v_ib[kn], v_if[kn], 0)

    # Slanted twin performance bars inside the chrome oval
    y_em = nose_sweep_y(0.0) + 0.001
    for bx, bz, sx, sz, ang in [
        (-0.022, em_cz, 0.010, 0.044, 18.0),
        (0.022, em_cz, 0.010, 0.044, 18.0),
        (0.0, em_cz, 0.048, 0.010, -10.0),
    ]:
        bar = bmesh.ops.create_cube(emb_bm, size=1.0)
        bmesh.ops.scale(emb_bm, vec=(sx, 0.009, sz), verts=bar["verts"])
        bmesh.ops.rotate(emb_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(ang), 3, "Y"), verts=bar["verts"])
        bmesh.ops.translate(emb_bm, vec=(bx, y_em, bz), verts=bar["verts"])

    # Geometric chrome "N" grille badge + red performance accent slash (mat_idx=1)
    for bx, bz, sx, sz, ang, m_i in [
        (nx_c - 0.016, nz_c, 0.0065, 0.022, 12.0, 0),
        (nx_c + 0.016, nz_c, 0.0065, 0.022, 12.0, 0),
        (nx_c, nz_c, 0.0065, 0.026, -34.0, 0),
        (nx_c + 0.024, nz_c - 0.003, 0.006, 0.016, 14.0, 1),
    ]:
        nb = bmesh.ops.create_cube(emb_bm, size=1.0)
        bmesh.ops.scale(emb_bm, vec=(sx, 0.009, sz), verts=nb["verts"])
        bmesh.ops.rotate(emb_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(ang), 3, "Y"), verts=nb["verts"])
        bmesh.ops.translate(emb_bm, vec=(bx, ny_c - 0.001, bz), verts=nb["verts"])
        for f in emb_bm.faces:
            if all(v in nb["verts"] for v in f.verts):
                f.material_index = m_i

    bmesh.ops.recalc_face_normals(emb_bm, faces=emb_bm.faces)
    link_mesh("FrontGrille_Emblem", emb_bm, [mats["chrome"], mats["accent_red"]], parent=body_group)

    # Sculpted Swept-Back i30 N Headlights Wrapping Onto Front Quarter Fender
    # (Gloss-Black Smoked Mask + Outer Perimeter Rim + Sharp Hockey-Stick LED DRL + Triple Cube Projectors)
    p_1855_hl = body_profile_at_y(-1.855)
    hl_bez_bm = bmesh.new()
    hl_lamp_bm = bmesh.new()
    for sign in (1.0, -1.0):
        flip = sign < 0

        # 1. Flush Gloss-Black Optical Housing matched 1-to-1 to brow, grille slope, cheek, & fender seam
        hl_rim = [
            Vector((sign * 0.370, nose_sweep_y(0.370) + 0.006, 0.640)),   # H0 inner top (grille corner)
            Vector((sign * 0.560, nose_sweep_y(0.560) + 0.014, 0.676)),   # H1 mid eyebrow
            Vector((sign * 0.702, nose_sweep_y(0.702) + 0.022, 0.702)),   # H2 outer-front eyebrow
            Vector((sign * 0.810, -1.805, 0.716)),                         # H3 sharp swept rear fender tip
            Vector((sign * p_1855_hl["hw_crease"], -1.855, 0.682)),        # H4 rear crease corner
            Vector((sign * 0.785, -1.915, 0.656)),                         # H4b mid-outer cheek rib
            Vector((sign * 0.732, nose_sweep_y(0.732) + 0.008, 0.626)),   # H5 front-outer lower corner
            Vector((sign * 0.568, nose_sweep_y(0.568) + 0.008, 0.584)),   # H6 mid lower crease
            Vector((sign * 0.422, nose_sweep_y(0.422) + 0.006, 0.570)),   # H7 inner lower point (hex grille slope)
        ]
        hl_cx = sum(v.x for v in hl_rim) / len(hl_rim)
        hl_cz = sum(v.z for v in hl_rim) / len(hl_rim)
        hl_back = []
        for idx_v, v in enumerate(hl_rim):
            side_w = 1.0 if idx_v in (3, 4, 5) else (0.55 if idx_v in (2, 6) else 0.15)
            dx_in = -sign * (0.028 * side_w + 0.004)
            dy_in = 0.012 if idx_v == 3 else (0.018 if idx_v in (4, 5) else 0.038)
            nz = hl_cz + (v.z - hl_cz) * 0.84
            nx = (hl_cx + (v.x - hl_cx) * 0.90) + dx_in
            hl_back.append(Vector((nx, v.y + dy_in, nz)))

        vr = [hl_bez_bm.verts.new(p) for p in hl_rim]
        vb = [hl_bez_bm.verts.new(p) for p in hl_back]
        f_hlb = hl_bez_bm.faces.new(vb if flip else list(reversed(vb)))
        f_hlb.material_index = 0
        for k in range(len(vr)):
            kn = (k + 1) % len(vr)
            add_clean_quad(hl_bez_bm, vr[k], vb[k], vb[kn], vr[kn], 0, flip=flip)

        # Proud smoked gloss-black inner housing divider baffles separating the 3 projector bays
        for fx, fz in [(0.515, 0.626), (0.610, 0.644), (0.706, 0.662)]:
            div_fin = bmesh.ops.create_cube(hl_bez_bm, size=1.0)
            bmesh.ops.scale(hl_bez_bm, vec=(0.009, 0.024, 0.056), verts=div_fin["verts"])
            bmesh.ops.rotate(hl_bez_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -16), 3, "Z"), verts=div_fin["verts"])
            bmesh.ops.translate(hl_bez_bm, vec=(sign * fx, nose_sweep_y(fx) + 0.026, fz), verts=div_fin["verts"])

        # 2. Iconic i30 N Hockey-Stick / V-Corner White LED DRL + Upper Eyebrow Strip + Triple Cube Optics
        def add_welded_drl_ribbon(pts_list, half_zs, depth_in=0.010, side_in=0.006, mat_i=0):
            vf_b, vf_t, vb_b, vb_t = [], [], [], []
            for p, hz in zip(pts_list, half_zs):
                vf_b.append(hl_lamp_bm.verts.new(p + Vector((0, 0, -hz))))
                vf_t.append(hl_lamp_bm.verts.new(p + Vector((0, 0, hz))))
                vb_b.append(hl_lamp_bm.verts.new(p + Vector((-sign * side_in, depth_in, -hz))))
                vb_t.append(hl_lamp_bm.verts.new(p + Vector((-sign * side_in, depth_in, hz))))
            for i in range(len(pts_list) - 1):
                add_clean_quad(hl_lamp_bm, vf_b[i], vf_b[i + 1], vf_t[i + 1], vf_t[i], mat_i, flip=flip)
                add_clean_quad(hl_lamp_bm, vf_t[i], vf_t[i + 1], vb_t[i + 1], vb_t[i], mat_i, flip=flip)
                add_clean_quad(hl_lamp_bm, vb_b[i], vb_b[i + 1], vf_b[i + 1], vf_b[i], mat_i, flip=flip)
                add_clean_quad(hl_lamp_bm, vb_t[i], vb_t[i + 1], vb_b[i + 1], vb_b[i], mat_i, flip=flip)
            add_clean_quad(hl_lamp_bm, vf_b[0], vf_t[0], vb_t[0], vb_b[0], mat_i, flip=flip)
            add_clean_quad(hl_lamp_bm, vf_t[-1], vf_b[-1], vb_b[-1], vb_t[-1], mat_i, flip=flip)

        # Sharp i30 N J-hook DRL: climbs inner grille corner, sweeps along lower edge & up fender wing
        drl_main_pts = [
            Vector((sign * 0.388, nose_sweep_y(0.388) + 0.012, 0.624)),
            Vector((sign * 0.422, nose_sweep_y(0.422) + 0.012, 0.580)),
            Vector((sign * 0.568, nose_sweep_y(0.568) + 0.014, 0.596)),
            Vector((sign * 0.726, nose_sweep_y(0.726) + 0.015, 0.635)),
            Vector((sign * 0.785, -1.908, 0.668)),
            Vector((sign * 0.808, -1.816, 0.708)),
        ]
        add_welded_drl_ribbon(drl_main_pts, [0.0044, 0.0050, 0.0052, 0.0050, 0.0044, 0.0034], depth_in=0.011, side_in=0.006, mat_i=0)

        # Sleek upper eyelid LED brow + outer amber corner accent tick
        drl_brow_pts = [
            Vector((sign * 0.398, nose_sweep_y(0.398) + 0.013, 0.638)),
            Vector((sign * 0.560, nose_sweep_y(0.560) + 0.019, 0.670)),
            Vector((sign * 0.698, nose_sweep_y(0.698) + 0.025, 0.696)),
            Vector((sign * 0.796, -1.825, 0.710)),
        ]
        add_welded_drl_ribbon(drl_brow_pts, [0.0034, 0.0038, 0.0038, 0.0028], depth_in=0.009, side_in=0.005, mat_i=0)

        # Inner chrome optical rail connecting the triple LED cube projectors
        rp0 = Vector((sign * 0.450, nose_sweep_y(0.450) + 0.024, 0.602))
        rp1 = Vector((sign * 0.684, nose_sweep_y(0.684) + 0.024, 0.640))
        if sign < 0:
            rp0, rp1 = rp1, rp0
        rf_b = hl_bez_bm.verts.new(rp0 + Vector((0, 0, -0.0026)))
        rf_t = hl_bez_bm.verts.new(rp0 + Vector((0, 0, 0.0026)))
        rt_b = hl_bez_bm.verts.new(rp1 + Vector((0, 0, -0.0026)))
        rt_t = hl_bez_bm.verts.new(rp1 + Vector((0, 0, 0.0026)))
        rb_b = hl_bez_bm.verts.new(rp0 + Vector((0, 0.011, -0.0026)))
        rb_t = hl_bez_bm.verts.new(rp0 + Vector((0, 0.011, 0.0026)))
        rk_b = hl_bez_bm.verts.new(rp1 + Vector((0, 0.011, -0.0026)))
        rk_t = hl_bez_bm.verts.new(rp1 + Vector((0, 0.011, 0.0026)))
        for qa, qb, qc, qd in [
            (rf_b, rt_b, rt_t, rf_t),
            (rf_t, rt_t, rk_t, rb_t),
            (rb_b, rk_b, rt_b, rf_b),
            (rk_b, rb_b, rb_t, rk_t),
        ]:
            add_clean_quad(hl_bez_bm, qa, qb, qc, qd, 2)

        # Triple LED projector optics (rounded 18-seg chrome shrouds + crisp faceted optical lenses)
        for px, pz, r_shroud, r_lens in [
            (0.468, 0.618, 0.023, 0.016),
            (0.564, 0.635, 0.025, 0.018),
            (0.660, 0.653, 0.025, 0.018),
        ]:
            py_val = nose_sweep_y(px) + 0.021
            yaw_h = -math.atan(2.0 * 0.092 * (sign * px) / (0.86 * 0.86))
            shroud = bmesh.ops.create_cone(
                hl_bez_bm, cap_ends=False, segments=18, radius1=r_shroud, radius2=r_shroud * 0.86, depth=0.020
            )
            bmesh.ops.rotate(hl_bez_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=shroud["verts"])
            bmesh.ops.rotate(hl_bez_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(yaw_h, 3, "Z"), verts=shroud["verts"])
            bmesh.ops.translate(hl_bez_bm, vec=(sign * px, py_val, pz), verts=shroud["verts"])
            for v in shroud["verts"]:
                for f in hl_bez_bm.faces:
                    if v in f.verts:
                        f.material_index = 2

            lens = bmesh.ops.create_cone(
                hl_lamp_bm, cap_ends=True, segments=18, radius1=r_lens, radius2=r_lens * 0.72, depth=0.016
            )
            bmesh.ops.rotate(hl_lamp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=lens["verts"])
            bmesh.ops.rotate(hl_lamp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(yaw_h, 3, "Z"), verts=lens["verts"])
            bmesh.ops.translate(hl_lamp_bm, vec=(sign * px, py_val - 0.001, pz), verts=lens["verts"])

        # 3. Recessed Side Air Curtains w/ Matte-Black Backing (mat_idx=1) + Sculpted Gloss-Black Frame (mat_idx=0)
        ac_front = [
            Vector((sign * 0.478, nose_sweep_y(0.478) + 0.006, 0.495)),
            Vector((sign * 0.575, nose_sweep_y(0.575) + 0.005, 0.498)),
            Vector((sign * 0.710, nose_sweep_y(0.710) + 0.005, 0.506)),
            Vector((sign * 0.712, nose_sweep_y(0.712) + 0.006, 0.312)),
            Vector((sign * 0.365, nose_sweep_y(0.365) + 0.006, 0.302)),
        ]
        ac_back = [Vector((p.x, p.y + 0.062, p.z)) for p in ac_front]
        va_f = [hl_bez_bm.verts.new(p) for p in ac_front]
        va_b = [hl_bez_bm.verts.new(p) for p in ac_back]
        f_acb = hl_bez_bm.faces.new(va_b if flip else list(reversed(va_b)))
        f_acb.material_index = 1
        for k in range(len(ac_front)):
            kn = (k + 1) % len(ac_front)
            add_clean_quad(hl_bez_bm, va_f[k], va_b[k], va_b[kn], va_f[kn], 0, flip=flip)

        # Gloss-black sculpted outer air-curtain frame bevels + vertical outer air-curtain duct separator
        tri_outer = [
            Vector((sign * 0.474, nose_sweep_y(0.474) + 0.003, 0.498)),
            Vector((sign * 0.575, nose_sweep_y(0.575) + 0.003, 0.502)),
            Vector((sign * 0.714, nose_sweep_y(0.714) + 0.003, 0.510)),
            Vector((sign * 0.714, nose_sweep_y(0.714) + 0.004, 0.310)),
            Vector((sign * 0.364, nose_sweep_y(0.364) + 0.005, 0.300)),
        ]
        tri_inner = [
            Vector((sign * 0.484, nose_sweep_y(0.484) + 0.013, 0.478)),
            Vector((sign * 0.572, nose_sweep_y(0.572) + 0.012, 0.482)),
            Vector((sign * 0.674, nose_sweep_y(0.674) + 0.012, 0.476)),
            Vector((sign * 0.680, nose_sweep_y(0.680) + 0.013, 0.324)),
            Vector((sign * 0.382, nose_sweep_y(0.382) + 0.013, 0.318)),
        ]
        vto = [hl_bez_bm.verts.new(p) for p in tri_outer]
        vti = [hl_bez_bm.verts.new(p) for p in tri_inner]
        for k in range(len(tri_outer)):
            kn = (k + 1) % len(tri_outer)
            add_clean_quad(hl_bez_bm, vto[k], vti[k], vti[kn], vto[kn], 0, flip=flip)

        # Sculpted 3D gloss-black outer C-boomerang blade + vertical inner air-curtain strake
        tri_pts_f = [
            Vector((sign * 0.714, nose_sweep_y(0.714) + 0.001, 0.510)),
            Vector((sign * 0.714, nose_sweep_y(0.714) + 0.002, 0.310)),
            Vector((sign * 0.642, nose_sweep_y(0.642) + 0.005, 0.312)),
            Vector((sign * 0.672, nose_sweep_y(0.672) + 0.006, 0.478)),
        ]
        tri_pts_b = [Vector((p.x, p.y + 0.024, p.z)) for p in tri_pts_f]
        wtf = [hl_bez_bm.verts.new(p) for p in tri_pts_f]
        wtb = [hl_bez_bm.verts.new(p) for p in tri_pts_b]
        add_clean_quad(hl_bez_bm, wtf[0], wtf[3], wtf[2], wtf[1], 0, flip=flip)
        add_clean_quad(hl_bez_bm, wtb[0], wtb[1], wtb[2], wtb[3], 0, flip=flip)
        for k in range(4):
            kn = (k + 1) % 4
            add_clean_quad(hl_bez_bm, wtf[k], wtb[k], wtb[kn], wtf[kn], 0, flip=flip)

        # Vertical gloss-black aero vane dividing outer air curtain channel from louver pocket
        vg_s = [
            (0.488, 0.316),
            (0.440, 0.422),
            (0.486, 0.486),
        ]
        vg_rings = []
        for vx, vz in vg_s:
            y_v = nose_sweep_y(vx)
            pts_vg = [
                Vector((sign * (vx - 0.007), y_v + 0.036, vz)),
                Vector((sign * (vx - 0.007), y_v + 0.008, vz)),
                Vector((sign * (vx + 0.007), y_v + 0.008, vz)),
                Vector((sign * (vx + 0.007), y_v + 0.036, vz)),
            ]
            vg_rings.append([hl_bez_bm.verts.new(p) for p in pts_vg])
        for i in range(len(vg_rings) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(hl_bez_bm, vg_rings[i][j], vg_rings[i + 1][j], vg_rings[i + 1][jn], vg_rings[i][jn], 0, flip=flip)
        add_clean_quad(hl_bez_bm, vg_rings[0][3], vg_rings[0][2], vg_rings[0][1], vg_rings[0][0], 0, flip=flip)
        add_clean_quad(hl_bez_bm, vg_rings[-1][0], vg_rings[-1][1], vg_rings[-1][2], vg_rings[-1][3], 0, flip=flip)

        # Twin swept gloss-black horizontal aero louver blades recessed cleanly inside intake frame
        for lv_z, x_in, x_out in [(0.440, 0.446, 0.674), (0.382, 0.415, 0.678), (0.330, 0.390, 0.654)]:
            lx0, lx1 = sign * x_in, sign * x_out
            if sign < 0:
                lx0, lx1 = lx1, lx0
            lv_xs = [lx0, 0.5 * (lx0 + lx1), lx1]
            lv_prof = [(0.036, lv_z - 0.006), (0.011, lv_z - 0.004), (0.011, lv_z + 0.005), (0.036, lv_z + 0.007)]
            lv_grid = [
                [hl_bez_bm.verts.new(Vector((lx, nose_sweep_y(lx) + dy, lz))) for dy, lz in lv_prof]
                for lx in lv_xs
            ]
            for i in range(len(lv_grid) - 1):
                for j in range(4):
                    jn = (j + 1) % 4
                    add_clean_quad(hl_bez_bm, lv_grid[i][j], lv_grid[i][jn], lv_grid[i + 1][jn], lv_grid[i + 1][j], 0)
            add_clean_quad(hl_bez_bm, lv_grid[0][3], lv_grid[0][2], lv_grid[0][1], lv_grid[0][0], 0)
            add_clean_quad(hl_bez_bm, lv_grid[-1][0], lv_grid[-1][1], lv_grid[-1][2], lv_grid[-1][3], 0)

    bmesh.ops.recalc_face_normals(hl_bez_bm, faces=hl_bez_bm.faces)
    bmesh.ops.recalc_face_normals(hl_lamp_bm, faces=hl_lamp_bm.faces)
    link_mesh("Headlight_Bezels", hl_bez_bm, [mats["gloss_black"], mats["tail_matte_black"], mats["chrome"]], parent=body_group)
    link_mesh("HeadlightLamps", hl_lamp_bm, mats["headlight_lamp"], parent=body_group, smooth_angle_deg=36)

    # Lower Central Intake w/ Recessed Frame, Exposed Aluminum Intercooler (FMIC) & Vertical Aero Strakes
    fb_bm = bmesh.new()
    # Matte backing behind lower air dam (mat_idx=0)
    vi0 = fb_bm.verts.new(Vector((-0.44, nose_sweep_y(0.44) + 0.044, 0.306)))
    vi1 = fb_bm.verts.new(Vector((0.44, nose_sweep_y(0.44) + 0.044, 0.306)))
    vi2 = fb_bm.verts.new(Vector((0.44, nose_sweep_y(0.44) + 0.046, 0.228)))
    vi3 = fb_bm.verts.new(Vector((-0.44, nose_sweep_y(0.44) + 0.046, 0.228)))
    fb_bm.faces.new((vi0, vi3, vi2, vi1))

    # Gloss-black recessed trapezoidal frame around lower center intake (mat_idx=1)
    li_out = [
        (-0.360, 0.008, 0.302),
        (0.360, 0.008, 0.302),
        (0.346, 0.009, 0.232),
        (-0.346, 0.009, 0.232),
    ]
    li_in = [
        (-0.336, 0.036, 0.292),
        (0.336, 0.036, 0.292),
        (0.324, 0.036, 0.240),
        (-0.324, 0.036, 0.240),
    ]
    vlo = [fb_bm.verts.new(Vector((px, nose_sweep_y(px) + dy, pz))) for px, dy, pz in li_out]
    vli = [fb_bm.verts.new(Vector((px, nose_sweep_y(px) + dy, pz))) for px, dy, pz in li_in]
    for k in range(4):
        kn = (k + 1) % 4
        add_clean_quad(fb_bm, vlo[k], vli[k], vli[kn], vlo[kn], 1)

    # Twin vertical gloss-black aero strakes + horizontal center slat framing the intercooler (mat_idx=1)
    for sx in (-0.172, 0.172):
        ys_t = nose_sweep_y(sx)
        st = bmesh.ops.create_cube(fb_bm, size=1.0)
        bmesh.ops.scale(fb_bm, vec=(0.015, 0.032, 0.068), verts=st["verts"])
        bmesh.ops.translate(fb_bm, vec=(sx, ys_t + 0.024, 0.266), verts=st["verts"])
        for f in fb_bm.faces:
            if all(v in st["verts"] for v in f.verts):
                f.material_index = 1

    slat_xs = [-0.33, -0.17, 0.0, 0.17, 0.33]
    slat_prof = [(0.030, 0.261), (0.012, 0.261), (0.012, 0.271), (0.030, 0.271)]
    slat_grid = [
        [fb_bm.verts.new(Vector((bx, nose_sweep_y(bx) + dy, bz))) for dy, bz in slat_prof]
        for bx in slat_xs
    ]
    for i in range(len(slat_grid) - 1):
        for j in range(4):
            jn = (j + 1) % 4
            add_clean_quad(fb_bm, slat_grid[i][j], slat_grid[i][jn], slat_grid[i + 1][jn], slat_grid[i + 1][j], 1)

    # Brushed cast-aluminum Front-Mount Intercooler (FMIC) core + vertical cooling fins (mat_idx=2)
    fmic = bmesh.ops.create_cube(fb_bm, size=1.0)
    bmesh.ops.scale(fb_bm, vec=(0.610, 0.026, 0.056), verts=fmic["verts"])
    bmesh.ops.translate(fb_bm, vec=(0.0, nose_sweep_y(0.0) + 0.042, 0.266), verts=fmic["verts"])
    for f in fb_bm.faces:
        if all(v in fmic["verts"] for v in f.verts):
            f.material_index = 2
    for fx in (-0.28, -0.22, -0.16, -0.10, -0.04, 0.02, 0.08, 0.14, 0.20, 0.26):
        rib = bmesh.ops.create_cube(fb_bm, size=1.0)
        bmesh.ops.scale(fb_bm, vec=(0.007, 0.008, 0.050), verts=rib["verts"])
        bmesh.ops.translate(fb_bm, vec=(fx, nose_sweep_y(0.0) + 0.028, 0.266), verts=rib["verts"])
        for f in fb_bm.faces:
            if all(v in rib["verts"] for v in f.verts):
                f.material_index = 2

    # Curved Front Bumper Backing Bulkhead strictly behind nose_sweep_y (mat_idx=0)
    bh_xs = [-0.66, -0.46, -0.24, 0.0, 0.24, 0.46, 0.66]
    bh_prof = [(0.056, 0.238), (0.056, 0.618), (0.092, 0.618), (0.092, 0.238)]
    bh_grid = [
        [fb_bm.verts.new(Vector((bx, nose_sweep_y(bx) + dy, bz))) for dy, bz in bh_prof]
        for bx in bh_xs
    ]
    for i in range(len(bh_grid) - 1):
        for j in range(len(bh_prof)):
            jn = (j + 1) % len(bh_prof)
            add_clean_quad(fb_bm, bh_grid[i][j], bh_grid[i][jn], bh_grid[i + 1][jn], bh_grid[i + 1][j], 0)
    add_clean_quad(fb_bm, bh_grid[0][3], bh_grid[0][2], bh_grid[0][1], bh_grid[0][0], 0)
    add_clean_quad(fb_bm, bh_grid[-1][0], bh_grid[-1][1], bh_grid[-1][2], bh_grid[-1][3], 0)

    bmesh.ops.recalc_face_normals(fb_bm, faces=fb_bm.faces)
    link_mesh("FrontBumper_Fascia", fb_bm, [mats["tail_matte_black"], mats["gloss_black"], mats["cast_alu"]], parent=body_group)

    # Two-Tier Sculpted Aero Front Splitter w/ Upturned Corner Dive-Plane Winglets & Recessed Red N Lip
    sp_lip_bm = bmesh.new()
    spl_xs = [-0.796, -0.735, -0.660, -0.540, -0.360, -0.180, 0.0, 0.180, 0.360, 0.540, 0.660, 0.735, 0.796]
    # Gloss-black upper splitter deck projecting aggressively forward, curving smoothly up at outer winglets
    spl_grid = []
    for x in spl_xs:
        ax = abs(x)
        yc = nose_sweep_y(x) + 0.002
        fwd_ext = -0.044 + 0.028 * smoothstep(0.60, 0.796, ax)
        wing_kick = 0.046 * smoothstep(0.67, 0.796, ax)
        top_lift = 0.016 * smoothstep(0.68, 0.796, ax)
        prof = [
            (0.090, 0.200 + wing_kick * 0.4),
            (fwd_ext + 0.004, 0.206 + wing_kick),
            (fwd_ext, 0.222 + wing_kick),
            (fwd_ext + 0.014, 0.233 + wing_kick + top_lift),
            (0.090, 0.233 + wing_kick * 0.4),
        ]
        spl_grid.append([sp_lip_bm.verts.new(Vector((x, yc + dy, dz))) for dy, dz in prof])
    for i in range(len(spl_grid) - 1):
        for j in range(len(spl_grid[i])):
            jn = (j + 1) % len(spl_grid[i])
            add_clean_quad(sp_lip_bm, spl_grid[i][j], spl_grid[i][jn], spl_grid[i + 1][jn], spl_grid[i + 1][j], 0)
    for end_idx, end_flip in [(0, True), (-1, False)]:
        r = spl_grid[end_idx]
        for j in range(1, len(r) - 1):
            add_clean_tri(sp_lip_bm, r[0], r[j], r[j + 1], 0, flip=end_flip)

    # Signature N Red Lower Lip Pinstripe tucked cleanly along lower front splitter edge (mat_idx=1)
    red_spl_xs = [-0.715, -0.620, -0.480, -0.320, -0.160, 0.0, 0.160, 0.320, 0.480, 0.620, 0.715]
    red_spl_grid = []
    for x in red_spl_xs:
        ax = abs(x)
        yc = nose_sweep_y(x) + 0.002
        fwd_ext = -0.045 + 0.018 * smoothstep(0.60, 0.715, ax)
        wing_kick = 0.016 * smoothstep(0.67, 0.715, ax)
        prof_rd = [
            (fwd_ext + 0.016, 0.197 + wing_kick),
            (fwd_ext - 0.004, 0.199 + wing_kick),
            (fwd_ext - 0.005, 0.212 + wing_kick),
            (fwd_ext + 0.016, 0.213 + wing_kick),
        ]
        red_spl_grid.append([sp_lip_bm.verts.new(Vector((x, yc + dy, dz))) for dy, dz in prof_rd])
    for i in range(len(red_spl_grid) - 1):
        for j in range(4):
            jn = (j + 1) % 4
            add_clean_quad(sp_lip_bm, red_spl_grid[i][j], red_spl_grid[i][jn], red_spl_grid[i + 1][jn], red_spl_grid[i + 1][j], 1)
    add_clean_quad(sp_lip_bm, red_spl_grid[0][3], red_spl_grid[0][2], red_spl_grid[0][1], red_spl_grid[0][0], 1)
    add_clean_quad(sp_lip_bm, red_spl_grid[-1][0], red_spl_grid[-1][1], red_spl_grid[-1][2], red_spl_grid[-1][3], 1)

    bmesh.ops.recalc_face_normals(sp_lip_bm, faces=sp_lip_bm.faces)
    link_mesh("FrontSplitter_Lip", sp_lip_bm, [mats["gloss_black"], mats["accent_red"]], parent=body_group, smooth_angle_deg=30)

    # -----------------------------------------------------------------------
    # Sculpted Two-Tone Rear Diffuser Valance w/ 6 Aero Strakes, F1 Center Fog Pod,
    # L-Shaped Corner Air Curtains, Beveled Red N Blade, Chamfered Twin Exhaust Tips
    # & Sharp Wrap-Around Dual-Chevron LED Taillights
    # -----------------------------------------------------------------------
    diff_bm = bmesh.new()

    def build_diffuser_strip(xs_list, z_bot_fn, z_top_fn, z_mid_fn, y_front_bias=0.0):
        grid = []
        for x in xs_list:
            ax = abs(x)
            yc = tail_sweep_y(x) - 0.012 + y_front_bias
            outer_w = smoothstep(0.54, 0.625, ax)
            zb = z_bot_fn(ax)
            zt = z_top_fn(ax, outer_w)
            zm = z_mid_fn(ax, outer_w)
            dy_top = 0.008 + 0.008 * outer_w
            dy_mid = 0.022 + 0.004 * outer_w
            prof = [
                (-0.19, zb),
                (0.004, zb),
                (dy_mid, zm),
                (dy_top, zt),
                (-0.19, zt),
            ]
            grid.append([diff_bm.verts.new(Vector((x, yc + dy, dz))) for dy, dz in prof])
        p_cnt = 5
        for i in range(len(grid) - 1):
            for j in range(p_cnt):
                jn = (j + 1) % p_cnt
                f = add_clean_quad(diff_bm, grid[i][j], grid[i][jn], grid[i + 1][jn], grid[i + 1][j], 0)
                f.material_index = 1 if j in (2, 3) else 0
        f0 = diff_bm.faces.new(list(reversed(grid[0])))
        f0.material_index = 0
        f1 = diff_bm.faces.new(grid[-1])
        f1.material_index = 0

    # Center lower diffuser bay (|x| <= 0.405, clear of exhaust arches)
    build_diffuser_strip(
        [-0.405, -0.360, -0.220, 0.0, 0.220, 0.360, 0.405],
        lambda _ax: 0.168,
        lambda _ax, ow: 0.404 + 0.014 * ow,
        lambda _ax, ow: 0.344 + 0.012 * ow,
    )

    # Left & Right Exhaust Arch Valance Bridging Over Each Tip (|x| in [0.405, 0.568])
    def arch_z_bot(ax):
        dx = abs(ax - 0.485)
        r_clear = 0.068  # +12mm clean gap around 112mm tips (r_out = 0.056)
        if dx >= r_clear:
            return 0.176
        dz = math.sqrt(max(0.0, r_clear * r_clear - dx * dx))
        return min(0.338, 0.260 + dz)

    for sign in (-1.0, 1.0):
        arch_xs = sorted([sign * v for v in (0.405, 0.422, 0.448, 0.485, 0.522, 0.548, 0.568)])
        build_diffuser_strip(
            arch_xs,
            arch_z_bot,
            lambda _ax, ow: 0.404 + 0.014 * ow,
            lambda ax, ow: max(arch_z_bot(ax) + 0.018, 0.344 + 0.012 * ow),
        )
        wing_xs = sorted([sign * v for v in (0.568, 0.595, 0.625)])
        build_diffuser_strip(
            wing_xs,
            lambda ax: 0.172 + 0.036 * smoothstep(0.568, 0.625, ax),
            lambda _ax, ow: 0.404 + 0.014 * ow,
            lambda _ax, ow: 0.344 + 0.012 * ow,
        )

    # Recessed matte-black inner exhaust pocket walls behind both circular cutouts
    for sign in (-1.0, 1.0):
        flip_p = sign < 0
        px0, px1 = sign * 0.398, sign * 0.576
        py_b = tail_sweep_y(0.485) - 0.172
        py_f = tail_sweep_y(0.485) - 0.132
        p_pts = [
            (px0, py_f, 0.170), (px1, py_f, 0.174), (px1, py_f, 0.352), (px0, py_f, 0.352),
            (px0, py_b, 0.170), (px1, py_b, 0.174), (px1, py_b, 0.352), (px0, py_b, 0.352),
        ]
        pv = [diff_bm.verts.new(Vector(pt)) for pt in p_pts]
        add_clean_quad(diff_bm, pv[0], pv[1], pv[2], pv[3], 0, flip=flip_p)
        add_clean_quad(diff_bm, pv[7], pv[6], pv[5], pv[4], 0, flip=flip_p)
        add_clean_quad(diff_bm, pv[3], pv[2], pv[6], pv[7], 0, flip=flip_p)
        add_clean_quad(diff_bm, pv[4], pv[5], pv[1], pv[0], 0, flip=flip_p)

    # 6 Sculpted Swept Aerodynamic Diffuser Strakes (tapered trailing fins) + F1 Center Pod
    for sx in (-0.325, -0.195, -0.068, 0.068, 0.195, 0.325):
        yc = tail_sweep_y(sx) - 0.012
        hw_f = 0.0085
        f_pts = [
            (sx - hw_f, yc - 0.125, 0.168),
            (sx + hw_f, yc - 0.125, 0.168),
            (sx + hw_f, yc + 0.036, 0.166),
            (sx - hw_f, yc + 0.036, 0.166),
            (sx - hw_f, yc + 0.022, 0.258),
            (sx + hw_f, yc + 0.022, 0.258),
            (sx + hw_f, yc + 0.008, 0.340),
            (sx - hw_f, yc + 0.008, 0.340),
        ]
        # Clean side-extruded fin prism
        v_fl = [
            diff_bm.verts.new(Vector((sx - hw_f, yc - 0.125, 0.168))),
            diff_bm.verts.new(Vector((sx - hw_f, yc + 0.036, 0.166))),
            diff_bm.verts.new(Vector((sx - hw_f, yc + 0.026, 0.242))),
            diff_bm.verts.new(Vector((sx - hw_f, yc + 0.008, 0.342))),
            diff_bm.verts.new(Vector((sx - hw_f, yc - 0.125, 0.342))),
        ]
        v_fr = [diff_bm.verts.new(Vector((sx + hw_f, p.co.y, p.co.z))) for p in v_fl]
        f_l = diff_bm.faces.new(list(reversed(v_fl)))
        f_l.material_index = 1
        f_r = diff_bm.faces.new(v_fr)
        f_r.material_index = 1
        for k in range(len(v_fl)):
            kn = (k + 1) % len(v_fl)
            add_clean_quad(diff_bm, v_fl[k], v_fr[k], v_fr[kn], v_fl[kn], 1)

    # Center F1-style trapezoidal gloss-black diffuser center fog housing
    yc0 = tail_sweep_y(0.0)
    f1_f = [
        diff_bm.verts.new(Vector((-0.044, yc0 + 0.016, 0.246))),
        diff_bm.verts.new(Vector((0.044, yc0 + 0.016, 0.246))),
        diff_bm.verts.new(Vector((0.030, yc0 + 0.016, 0.192))),
        diff_bm.verts.new(Vector((-0.030, yc0 + 0.016, 0.192))),
    ]
    f1_b = [diff_bm.verts.new(Vector((v.co.x, v.co.y - 0.045, v.co.z))) for v in f1_f]
    add_clean_quad(diff_bm, f1_f[0], f1_f[1], f1_f[2], f1_f[3], 1)
    add_clean_quad(diff_bm, f1_b[3], f1_b[2], f1_b[1], f1_b[0], 1)
    for k in range(4):
        kn = (k + 1) % 4
        add_clean_quad(diff_bm, f1_f[k], f1_b[k], f1_b[kn], f1_f[kn], 1)

    # Sculpted Gloss-Black L-Shaped Rear Bumper Corner Air-Curtain Pods & Side Fins
    for sign in (1.0, -1.0):
        flip = sign < 0
        # Horizontal lower reflector housing pod
        pod_pts = [
            (0.616, 0.412, 0.012),
            (0.752, 0.428, 0.004),
            (0.748, 0.378, -0.004),
            (0.612, 0.368, 0.005),
        ]
        vf = [diff_bm.verts.new(Vector((sign * px, tail_sweep_y(px) + dy, pz))) for px, pz, dy in pod_pts]
        vb = [diff_bm.verts.new(Vector((sign * px, tail_sweep_y(px) + dy - 0.024, pz))) for px, pz, dy in pod_pts]
        add_clean_quad(diff_bm, vf[0], vf[1], vf[2], vf[3], 1, flip=flip)
        add_clean_quad(diff_bm, vb[3], vb[2], vb[1], vb[0], 1, flip=flip)
        for k in range(4):
            kn = (k + 1) % 4
            add_clean_quad(diff_bm, vf[k], vb[k], vb[kn], vf[kn], 1, flip=flip)

        # Vertical outer rear bumper air-curtain blade framing the rear haunch edge
        vent_pts = [
            (0.730, 0.560, 0.008),
            (0.768, 0.556, -0.004),
            (0.756, 0.422, -0.004),
            (0.722, 0.420, 0.008),
        ]
        vtf = [diff_bm.verts.new(Vector((sign * px, tail_sweep_y(px) + dy, pz))) for px, pz, dy in vent_pts]
        vtb = [diff_bm.verts.new(Vector((sign * px, tail_sweep_y(px) + dy - 0.020, pz))) for px, pz, dy in vent_pts]
        add_clean_quad(diff_bm, vtf[0], vtf[1], vtf[2], vtf[3], 1, flip=flip)
        add_clean_quad(diff_bm, vtb[3], vtb[2], vtb[1], vtb[0], 1, flip=flip)
        for k in range(4):
            kn = (k + 1) % 4
            add_clean_quad(diff_bm, vtf[k], vtb[k], vtb[kn], vtf[kn], 1, flip=flip)

    bmesh.ops.recalc_face_normals(diff_bm, faces=diff_bm.faces)
    link_mesh(
        "RearDiffuser_MatteBlack",
        diff_bm,
        [mats["tail_matte_black"], mats["gloss_black"]],
        parent=body_group,
        smooth_angle_deg=30,
    )

    # Crisp Beveled Flat-Faced Red N Diffuser Brow Accent Blade arching smoothly over exhausts
    red_bm = bmesh.new()
    red_pts = [
        (-0.574, 0.346, 0.011),
        (-0.542, 0.354, 0.013),
        (-0.514, 0.360, 0.015),
        (-0.485, 0.362, 0.016),
        (-0.456, 0.360, 0.015),
        (-0.428, 0.354, 0.013),
        (-0.394, 0.349, 0.012),
        (-0.200, 0.349, 0.013),
        (0.0, 0.349, 0.013),
        (0.200, 0.349, 0.013),
        (0.394, 0.349, 0.012),
        (0.428, 0.354, 0.013),
        (0.456, 0.360, 0.015),
        (0.485, 0.362, 0.016),
        (0.514, 0.360, 0.015),
        (0.542, 0.354, 0.013),
        (0.574, 0.346, 0.011),
    ]
    r_rings = []
    for px, pz, dy in red_pts:
        yc = tail_sweep_y(px) + dy
        prof_r = [
            (yc - 0.016, pz + 0.007),
            (yc + 0.005, pz + 0.005),
            (yc + 0.008, pz),
            (yc + 0.005, pz - 0.005),
            (yc - 0.016, pz - 0.007),
        ]
        r_rings.append([red_bm.verts.new(Vector((px, ry, rz))) for ry, rz in prof_r])
    for i in range(len(r_rings) - 1):
        for j in range(5):
            jn = (j + 1) % 5
            add_clean_quad(red_bm, r_rings[i][j], r_rings[i][jn], r_rings[i + 1][jn], r_rings[i + 1][j], 0)
    red_bm.faces.new(list(reversed(r_rings[0])))
    red_bm.faces.new(r_rings[-1])
    bmesh.ops.recalc_face_normals(red_bm, faces=red_bm.faces)
    link_mesh("RearDiffuser_RedStripe", red_bm, mats["accent_red"], parent=body_group, smooth_angle_deg=35)

    # Large Double-Walled Chamfered Performance Exhaust Tips + Deep Matte Acoustic Bores
    rtip_bm = bmesh.new()
    rbore_bm = bmesh.new()
    for sign in (1.0, -1.0):
        cx = sign * 0.485
        cy = tail_sweep_y(cx) - 0.004
        cz = 0.260
        segs_e = 24
        r_out, r_lip, r_in = 0.056, 0.052, 0.044
        y_back = cy - 0.120
        tip_rings = []
        for k in range(segs_e):
            ang = 2 * math.pi * k / segs_e
            ca, sa = math.cos(ang), math.sin(ang)
            # Subtle sporty slash-cut (upper edge protrudes +6mm past bottom edge)
            slant = 0.006 * sa
            y_front = cy + 0.038 + slant
            tip_rings.append([
                rtip_bm.verts.new(Vector((cx + r_out * ca, y_back, cz + r_out * sa))),
                rtip_bm.verts.new(Vector((cx + r_out * ca, y_front - 0.005, cz + r_out * sa))),
                rtip_bm.verts.new(Vector((cx + r_lip * ca, y_front, cz + r_lip * sa))),
                rtip_bm.verts.new(Vector((cx + r_in * ca, y_front - 0.005, cz + r_in * sa))),
                rtip_bm.verts.new(Vector((cx + r_in * ca, y_back, cz + r_in * sa))),
            ])
        for k in range(segs_e):
            kn = (k + 1) % segs_e
            for j in range(4):
                rtip_bm.faces.new((tip_rings[k][j], tip_rings[kn][j], tip_rings[kn][j + 1], tip_rings[k][j + 1]))

        bore = bmesh.ops.create_cone(rbore_bm, cap_ends=True, segments=18, radius1=r_in * 0.96, radius2=r_in * 0.96, depth=0.11)
        bmesh.ops.rotate(rbore_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=bore["verts"])
        bmesh.ops.translate(rbore_bm, vec=(cx, cy - 0.046, cz), verts=bore["verts"])

    bmesh.ops.recalc_face_normals(rtip_bm, faces=rtip_bm.faces)
    link_mesh("Exhaust_RearDualTips", rtip_bm, mats["chrome"], parent=body_group, smooth_angle_deg=42)
    link_mesh("Exhaust_RearDualBores", rbore_bm, mats["tail_matte_black"], parent=body_group)

    # Framed European License Plate tucked crisply inside trapezoidal bumper recess
    pl_bm = bmesh.new()
    pl_frame = bmesh.ops.create_cube(pl_bm, size=1.0)
    bmesh.ops.scale(pl_bm, vec=(0.422, 0.011, 0.102), verts=pl_frame["verts"])
    bmesh.ops.translate(pl_bm, vec=(0.0, tail_sweep_y(0.0) - 0.008, 0.498), verts=pl_frame["verts"])
    for f in pl_bm.faces:
        f.material_index = 1
    res_p = bmesh.ops.create_cube(pl_bm, size=1.0)
    bmesh.ops.scale(pl_bm, vec=(0.402, 0.012, 0.086), verts=res_p["verts"])
    bmesh.ops.translate(pl_bm, vec=(0.0, tail_sweep_y(0.0) - 0.004, 0.498), verts=res_p["verts"])
    pl_face_verts = set(res_p["verts"])
    for f in pl_bm.faces:
        if any(v in pl_face_verts for v in f.verts):
            f.material_index = 0
    link_mesh("Rear_LicensePlate", pl_bm, [mats["plate_white"], mats["gloss_black"]], parent=body_group)

    # Clean Faceted Chrome Oval Hatch Emblem tilted flush against sloped tailgate (-32°)
    rem_bm = bmesh.new()
    rem_segs = 14
    rx_o, rz_o = 0.062, 0.026
    rx_i, rz_i = 0.049, 0.019
    rv_of, rv_ob, rv_if, rv_ib = [], [], [], []
    for k in range(rem_segs):
        ang = 2.0 * math.pi * k / rem_segs
        ca, sa = math.cos(ang), math.sin(ang)
        xo, zo = rx_o * ca, rz_o * sa
        xi, zi = rx_i * ca, rz_i * sa
        rv_of.append(rem_bm.verts.new(Vector((xo, 0.008, zo))))
        rv_ob.append(rem_bm.verts.new(Vector((xo, -0.005, zo))))
        rv_if.append(rem_bm.verts.new(Vector((xi, 0.008, zi))))
        rv_ib.append(rem_bm.verts.new(Vector((xi, -0.005, zi))))
    for k in range(rem_segs):
        kn = (k + 1) % rem_segs
        add_clean_quad(rem_bm, rv_of[k], rv_if[k], rv_if[kn], rv_of[kn], 0)
        add_clean_quad(rem_bm, rv_of[k], rv_of[kn], rv_ob[kn], rv_ob[k], 0)
        add_clean_quad(rem_bm, rv_if[k], rv_ib[k], rv_ib[kn], rv_if[kn], 0)
    rv_bg_f = [rem_bm.verts.new(Vector((rx_i * math.cos(2.0 * math.pi * k / rem_segs), 0.001, rz_i * math.sin(2.0 * math.pi * k / rem_segs)))) for k in range(rem_segs)]
    rv_bg_b = [rem_bm.verts.new(Vector((rx_i * math.cos(2.0 * math.pi * k / rem_segs), -0.005, rz_i * math.sin(2.0 * math.pi * k / rem_segs)))) for k in range(rem_segs)]
    f_rbg_f = rem_bm.faces.new(rv_bg_f)
    f_rbg_f.material_index = 1
    f_rbg_b = rem_bm.faces.new(list(reversed(rv_bg_b)))
    f_rbg_b.material_index = 1
    for bx, bz, sx, sz, ang in [
        (-0.018, 0.0, 0.0085, 0.036, 18.0),
        (0.018, 0.0, 0.0085, 0.036, 18.0),
        (0.0, 0.0, 0.039, 0.0075, -12.0),
    ]:
        bar = bmesh.ops.create_cube(rem_bm, size=1.0)
        bmesh.ops.scale(rem_bm, vec=(sx, 0.007, sz), verts=bar["verts"])
        bmesh.ops.rotate(rem_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(ang), 3, "Y"), verts=bar["verts"])
        bmesh.ops.translate(rem_bm, vec=(bx, 0.005, bz), verts=bar["verts"])
    bmesh.ops.rotate(rem_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-32.0), 3, "X"), verts=rem_bm.verts)
    bmesh.ops.translate(rem_bm, vec=(0.0, tail_sweep_y(0.0) - 0.001, 0.892), verts=rem_bm.verts)
    bmesh.ops.recalc_face_normals(rem_bm, faces=rem_bm.faces)
    link_mesh("RearHatch_Emblem", rem_bm, [mats["chrome"], mats["gloss_black"]], parent=body_group)

    # -----------------------------------------------------------------------
    # Sculpted Wrap-Around i30 N Dual-Chevron LED Taillights w/ Smoked Housing
    # & Framed Gloss-Black Eyelid Bezel + Crystal Reverse Bar
    # -----------------------------------------------------------------------
    tl_bez_bm = bmesh.new()
    tl_bm = bmesh.new()
    rev_bm = bmesh.new()
    p_171 = body_profile_at_y(1.71)
    p_179 = body_profile_at_y(1.79)

    def tg_dy_at_z(z_val):
        if z_val >= 0.868:
            t = max(0.0, min(1.0, (z_val - 0.868) / (0.922 - 0.868)))
            return 0.012 * (1.0 - t) - 0.022 * t
        t = max(0.0, min(1.0, (z_val - 0.772) / (0.868 - 0.772)))
        return -0.008 * (1.0 - t) + 0.012 * t

    def make_bezel_strip(bm_target, outer_t, outer_b, inner_t, inner_b, flip_s, mat_idx=0):
        vot = [bm_target.verts.new(p) for p in outer_t]
        vob = [bm_target.verts.new(p) for p in outer_b]
        vit = [bm_target.verts.new(p) for p in inner_t]
        vib = [bm_target.verts.new(p) for p in inner_b]
        n = len(outer_t)
        for k in range(n - 1):
            add_clean_quad(bm_target, vot[k], vot[k + 1], vob[k + 1], vob[k], mat_idx, flip=flip_s)
            add_clean_quad(bm_target, vit[k], vib[k], vib[k + 1], vit[k + 1], mat_idx, flip=flip_s)
            add_clean_quad(bm_target, vit[k], vit[k + 1], vot[k + 1], vot[k], mat_idx, flip=flip_s)
            add_clean_quad(bm_target, vob[k], vob[k + 1], vib[k + 1], vib[k], mat_idx, flip=flip_s)
        add_clean_quad(bm_target, vit[0], vot[0], vob[0], vib[0], mat_idx, flip=flip_s)
        add_clean_quad(bm_target, vot[-1], vit[-1], vib[-1], vob[-1], mat_idx, flip=flip_s)

    def make_3row_shell(bm_target, f_top, f_mid, f_bot, b_top, b_mid, b_bot, flip_s, mat_idx=0):
        vft = [bm_target.verts.new(p) for p in f_top]
        vfm = [bm_target.verts.new(p) for p in f_mid]
        vfb = [bm_target.verts.new(p) for p in f_bot]
        vbt = [bm_target.verts.new(p) for p in b_top]
        vbm = [bm_target.verts.new(p) for p in b_mid]
        vbb = [bm_target.verts.new(p) for p in b_bot]
        n = len(f_top)
        for k in range(n - 1):
            add_clean_quad(bm_target, vft[k], vft[k + 1], vfm[k + 1], vfm[k], mat_idx, flip=flip_s)
            add_clean_quad(bm_target, vfm[k], vfm[k + 1], vfb[k + 1], vfb[k], mat_idx, flip=flip_s)
            add_clean_quad(bm_target, vbt[k], vbm[k], vbm[k + 1], vbt[k + 1], mat_idx, flip=flip_s)
            add_clean_quad(bm_target, vbm[k], vbb[k], vbb[k + 1], vbm[k + 1], mat_idx, flip=flip_s)
            add_clean_quad(bm_target, vbt[k], vbt[k + 1], vft[k + 1], vft[k], mat_idx, flip=flip_s)
            add_clean_quad(bm_target, vfb[k], vfb[k + 1], vbb[k + 1], vbb[k], mat_idx, flip=flip_s)
        add_clean_quad(bm_target, vbt[0], vft[0], vfm[0], vbm[0], mat_idx, flip=flip_s)
        add_clean_quad(bm_target, vbm[0], vfm[0], vfb[0], vbb[0], mat_idx, flip=flip_s)
        add_clean_quad(bm_target, vft[-1], vbt[-1], vbm[-1], vfm[-1], mat_idx, flip=flip_s)
        add_clean_quad(bm_target, vfm[-1], vbm[-1], vbb[-1], vfb[-1], mat_idx, flip=flip_s)

    for sign in (1.0, -1.0):
        flip = sign < 0
        # 1. Dark smoked matte inner housing backing + gloss-black eyelid frame
        tl_rim_top = [
            Vector((sign * 0.198, tail_sweep_y(0.198) + tg_dy_at_z(0.896) + 0.012, 0.896)),
            Vector((sign * 0.340, tail_sweep_y(0.340) + tg_dy_at_z(0.910) + 0.012, 0.910)),
            Vector((sign * 0.560, tail_sweep_y(0.560) + tg_dy_at_z(0.920) + 0.012, 0.920)),
            Vector((sign * 0.720, tail_sweep_y(0.720) + tg_dy_at_z(0.922) + 0.016, 0.922)),
            Vector((sign * (p_tail["hw_crease"] + 0.011), 1.858, 0.920)),
            Vector((sign * (p_179["hw_crease"] + 0.014), 1.790, 0.930)),
            Vector((sign * (p_171["hw_crease"] + 0.011), 1.710, 0.924)),
        ]
        tl_rim_mid = [
            Vector((sign * 0.214, tail_sweep_y(0.214) + tg_dy_at_z(0.868) + 0.012, 0.868)),
            Vector((sign * 0.350, tail_sweep_y(0.350) + tg_dy_at_z(0.868) + 0.012, 0.868)),
            Vector((sign * 0.568, tail_sweep_y(0.568) + tg_dy_at_z(0.872) + 0.012, 0.872)),
            Vector((sign * 0.728, tail_sweep_y(0.728) + tg_dy_at_z(0.882) + 0.016, 0.882)),
            Vector((sign * (p_tail["hw_crease"] + 0.014), 1.856, 0.892)),
            Vector((sign * (p_179["hw_crease"] + 0.016), 1.790, 0.906)),
            Vector((sign * (p_171["hw_crease"] + 0.012), 1.710, 0.914)),
        ]
        tl_rim_bot = [
            Vector((sign * 0.232, tail_sweep_y(0.232) + tg_dy_at_z(0.842) + 0.012, 0.842)),
            Vector((sign * 0.360, tail_sweep_y(0.360) + tg_dy_at_z(0.832) + 0.012, 0.832)),
            Vector((sign * 0.575, tail_sweep_y(0.575) + tg_dy_at_z(0.832) + 0.012, 0.832)),
            Vector((sign * 0.735, tail_sweep_y(0.735) + tg_dy_at_z(0.850) + 0.016, 0.850)),
            Vector((sign * (p_tail["hw_crease"] + 0.016), 1.855, 0.866)),
            Vector((sign * (p_179["hw_crease"] + 0.017), 1.790, 0.884)),
            Vector((sign * (p_171["hw_crease"] + 0.013), 1.710, 0.904)),
        ]
        tl_back_top = [Vector((p.x - sign * (0.024 if k >= 4 else 0.0), p.y - (0.026 if k < 4 else 0.0), p.z)) for k, p in enumerate(tl_rim_top)]
        tl_back_mid = [Vector((p.x - sign * (0.024 if k >= 4 else 0.0), p.y - (0.026 if k < 4 else 0.0), p.z)) for k, p in enumerate(tl_rim_mid)]
        tl_back_bot = [Vector((p.x - sign * (0.024 if k >= 4 else 0.0), p.y - (0.026 if k < 4 else 0.0), p.z)) for k, p in enumerate(tl_rim_bot)]
        make_3row_shell(tl_bez_bm, tl_rim_top, tl_rim_mid, tl_rim_bot, tl_back_top, tl_back_mid, tl_back_bot, flip, mat_idx=1)

        # Raised top & bottom gloss-black eyelid frame rails (+9mm proud of housing backing)
        top_rail_front = [Vector((p.x + (sign * 0.009 if k >= 4 else 0.0), p.y + (0.009 if k < 4 else 0.0), p.z)) for k, p in enumerate(tl_rim_top)]
        top_rail_low = [Vector((p.x, p.y, p.z - 0.009)) for p in top_rail_front]
        make_bezel_strip(tl_bez_bm, top_rail_front, top_rail_low, tl_rim_top, [Vector((p.x, p.y, p.z - 0.009)) for p in tl_rim_top], flip, mat_idx=0)

        bot_rail_front = [Vector((p.x + (sign * 0.009 if k >= 4 else 0.0), p.y + (0.009 if k < 4 else 0.0), p.z)) for k, p in enumerate(tl_rim_bot)]
        bot_rail_up = [Vector((p.x, p.y, p.z + 0.009)) for p in bot_rail_front]
        make_bezel_strip(tl_bez_bm, bot_rail_up, bot_rail_front, [Vector((p.x, p.y, p.z + 0.009)) for p in tl_rim_bot], tl_rim_bot, flip, mat_idx=0)

        # 2. Signature Dual-Chevron Ruby LED Light Guides
        # Upper sweeping eyebrow blade wrapping seamlessly around the rear quarter
        up_top = [
            Vector((sign * 0.212, tl_rim_top[0].y + 0.006, 0.891)),
            Vector((sign * 0.345, tl_rim_top[1].y + 0.006, 0.903)),
            Vector((sign * 0.560, tl_rim_top[2].y + 0.006, 0.912)),
            Vector((sign * 0.715, tl_rim_top[3].y + 0.006, 0.914)),
            Vector((tl_rim_top[4].x + sign * 0.0055, 1.858, 0.913)),
            Vector((tl_rim_top[5].x + sign * 0.0055, 1.790, 0.922)),
            Vector((tl_rim_top[6].x + sign * 0.0055, 1.716, 0.919)),
        ]
        up_mid = [
            Vector((sign * 0.218, tl_rim_mid[0].y + 0.006, 0.883)),
            Vector((sign * 0.350, tl_rim_mid[1].y + 0.006, 0.893)),
            Vector((sign * 0.563, tl_rim_mid[2].y + 0.006, 0.899)),
            Vector((sign * 0.719, tl_rim_mid[3].y + 0.006, 0.903)),
            Vector((tl_rim_mid[4].x + sign * 0.0055, 1.857, 0.904)),
            Vector((tl_rim_mid[5].x + sign * 0.0055, 1.790, 0.916)),
            Vector((tl_rim_mid[6].x + sign * 0.0055, 1.716, 0.916)),
        ]
        up_bot = [
            Vector((sign * 0.224, tl_rim_mid[0].y + 0.006, 0.876)),
            Vector((sign * 0.354, tl_rim_mid[1].y + 0.006, 0.884)),
            Vector((sign * 0.566, tl_rim_mid[2].y + 0.006, 0.888)),
            Vector((sign * 0.722, tl_rim_mid[3].y + 0.006, 0.893)),
            Vector((tl_rim_mid[4].x + sign * 0.0055, 1.856, 0.897)),
            Vector((tl_rim_mid[5].x + sign * 0.0055, 1.790, 0.910)),
            Vector((tl_rim_mid[6].x + sign * 0.0055, 1.716, 0.913)),
        ]
        up_bt = [Vector((p.x - sign * (0.012 if k >= 4 else 0.0), p.y - (0.012 if k < 4 else 0.0), p.z)) for k, p in enumerate(up_top)]
        up_bm = [Vector((p.x - sign * (0.012 if k >= 4 else 0.0), p.y - (0.012 if k < 4 else 0.0), p.z)) for k, p in enumerate(up_mid)]
        up_bb = [Vector((p.x - sign * (0.012 if k >= 4 else 0.0), p.y - (0.012 if k < 4 else 0.0), p.z)) for k, p in enumerate(up_bot)]
        make_3row_shell(tl_bm, up_top, up_mid, up_bot, up_bt, up_bm, up_bb, flip)

        # Lower outer C-chevron LED blade (crisp dark separation gap under upper blade)
        lo_top = [
            Vector((sign * 0.452, tl_rim_mid[2].y + 0.006, 0.861)),
            Vector((sign * 0.568, tl_rim_mid[2].y + 0.006, 0.861)),
            Vector((sign * 0.724, tl_rim_mid[3].y + 0.006, 0.873)),
            Vector((tl_rim_mid[4].x + sign * 0.0055, 1.856, 0.882)),
            Vector((tl_rim_mid[5].x + sign * 0.0055, 1.790, 0.897)),
        ]
        lo_mid = [
            Vector((sign * 0.455, tl_rim_mid[2].y + 0.006, 0.852)),
            Vector((sign * 0.570, tl_rim_mid[2].y + 0.006, 0.850)),
            Vector((sign * 0.726, tl_rim_mid[3].y + 0.006, 0.864)),
            Vector((tl_rim_bot[4].x + sign * 0.0055, 1.855, 0.876)),
            Vector((tl_rim_bot[5].x + sign * 0.0055, 1.790, 0.892)),
        ]
        lo_bot = [
            Vector((sign * 0.458, tl_rim_bot[2].y + 0.006, 0.842)),
            Vector((sign * 0.572, tl_rim_bot[2].y + 0.006, 0.840)),
            Vector((sign * 0.728, tl_rim_bot[3].y + 0.006, 0.856)),
            Vector((tl_rim_bot[4].x + sign * 0.0055, 1.855, 0.870)),
            Vector((tl_rim_bot[5].x + sign * 0.0055, 1.790, 0.888)),
        ]
        lo_bt = [Vector((p.x - sign * (0.012 if k >= 3 else 0.0), p.y - (0.012 if k < 3 else 0.0), p.z)) for k, p in enumerate(lo_top)]
        lo_bm = [Vector((p.x - sign * (0.012 if k >= 3 else 0.0), p.y - (0.012 if k < 3 else 0.0), p.z)) for k, p in enumerate(lo_mid)]
        lo_bb = [Vector((p.x - sign * (0.012 if k >= 3 else 0.0), p.y - (0.012 if k < 3 else 0.0), p.z)) for k, p in enumerate(lo_bot)]
        make_3row_shell(tl_bm, lo_top, lo_mid, lo_bot, lo_bt, lo_bm, lo_bb, flip)

        # 3. Clean Crystal-White Reverse / Turn Strip tucked neatly under the inner red LED blade
        rv_top = [
            Vector((sign * 0.240, tail_sweep_y(0.240) + tg_dy_at_z(0.858) + 0.018, 0.858)),
            Vector((sign * 0.342, tail_sweep_y(0.342) + tg_dy_at_z(0.854) + 0.018, 0.854)),
            Vector((sign * 0.436, tail_sweep_y(0.436) + tg_dy_at_z(0.854) + 0.018, 0.854)),
        ]
        rv_bot = [
            Vector((sign * 0.248, tail_sweep_y(0.248) + tg_dy_at_z(0.846) + 0.018, 0.846)),
            Vector((sign * 0.348, tail_sweep_y(0.348) + tg_dy_at_z(0.842) + 0.018, 0.842)),
            Vector((sign * 0.438, tail_sweep_y(0.438) + tg_dy_at_z(0.842) + 0.018, 0.842)),
        ]
        rv_bt = [Vector((p.x, p.y - 0.012, p.z)) for p in rv_top]
        rv_bb = [Vector((p.x, p.y - 0.012, p.z)) for p in rv_bot]
        make_bezel_strip(rev_bm, rv_top, rv_bot, rv_bt, rv_bb, flip)

    bmesh.ops.recalc_face_normals(tl_bez_bm, faces=tl_bez_bm.faces)
    bmesh.ops.recalc_face_normals(tl_bm, faces=tl_bm.faces)
    bmesh.ops.recalc_face_normals(rev_bm, faces=rev_bm.faces)
    link_mesh("Taillight_Bezels", tl_bez_bm, [mats["gloss_black"], mats["tail_matte_black"]], parent=body_group)
    link_mesh("TaillightLamps", tl_bm, mats["taillight_lamp"], parent=body_group, smooth_angle_deg=28)
    link_mesh("TaillightReverseStrip", rev_bm, mats["reverse_white"], parent=body_group)

    # Lower Red Rear Reflectors recessed in corner pods + Center F1 Diffuser Fog Lens
    rmk_bm = bmesh.new()
    for sign in (1.0, -1.0):
        flip = sign < 0
        mk_pts = [
            (0.626, 0.404, 0.014),
            (0.736, 0.418, 0.006),
            (0.732, 0.388, 0.001),
            (0.624, 0.378, 0.009),
        ]
        mf = [rmk_bm.verts.new(Vector((sign * px, tail_sweep_y(px) + dy, pz))) for px, pz, dy in mk_pts]
        mb = [rmk_bm.verts.new(Vector((sign * px, tail_sweep_y(px) + dy - 0.012, pz))) for px, pz, dy in mk_pts]
        add_clean_quad(rmk_bm, mf[0], mf[1], mf[2], mf[3], 0, flip=flip)
        add_clean_quad(rmk_bm, mb[3], mb[2], mb[1], mb[0], 0, flip=flip)
        for k in range(4):
            kn = (k + 1) % 4
            add_clean_quad(rmk_bm, mf[k], mb[k], mb[kn], mf[kn], 0, flip=flip)

    # Center F1 diffuser fog lens inset neatly into center diffuser pod
    yc0 = tail_sweep_y(0.0)
    f1l_f = [
        rmk_bm.verts.new(Vector((-0.032, yc0 + 0.019, 0.238))),
        rmk_bm.verts.new(Vector((0.032, yc0 + 0.019, 0.238))),
        rmk_bm.verts.new(Vector((0.020, yc0 + 0.019, 0.200))),
        rmk_bm.verts.new(Vector((-0.020, yc0 + 0.019, 0.200))),
    ]
    f1l_b = [rmk_bm.verts.new(Vector((v.co.x, v.co.y - 0.010, v.co.z))) for v in f1l_f]
    add_clean_quad(rmk_bm, f1l_f[0], f1l_f[1], f1l_f[2], f1l_f[3], 0)
    add_clean_quad(rmk_bm, f1l_b[3], f1l_b[2], f1l_b[1], f1l_b[0], 0)
    for k in range(4):
        kn = (k + 1) % 4
        add_clean_quad(rmk_bm, f1l_f[k], f1l_b[k], f1l_b[kn], f1l_f[kn], 0)

    bmesh.ops.recalc_face_normals(rmk_bm, faces=rmk_bm.faces)
    link_mesh("RearSideMarkers", rmk_bm, mats["rear_marker"], parent=body_group)

    # Flush Front Fender N-Side Garnish Badge + Integrated Amber Side Repeater (replaces floating markers)
    fvent_bm = bmesh.new()
    mk_bm = bmesh.new()
    for sign in (1.0, -1.0):
        flip = sign < 0
        # Gloss-black swept fender blade hugging crease zone behind front arch (y = -0.920 .. -0.780)
        fv_ys = [-0.920, -0.855, -0.785]
        fv_rings = []
        for idx, yy in enumerate(fv_ys):
            pf = body_profile_at_y(yy)
            x_in = pf["hw_crease"] - 0.010
            x_out = pf["hw_crease"] + (0.008 if idx == 1 else 0.005)
            z_c = pf["z_crease"] - 0.022
            hh = 0.014 if idx == 0 else (0.020 if idx == 1 else 0.016)
            pts_fv = [
                Vector((sign * x_in, yy, z_c - hh)),
                Vector((sign * x_out, yy, z_c - hh * 0.80)),
                Vector((sign * x_out, yy, z_c + hh * 0.80)),
                Vector((sign * x_in, yy, z_c + hh)),
            ]
            fv_rings.append([fvent_bm.verts.new(pt) for pt in pts_fv])
        for i in range(len(fv_rings) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(fvent_bm, fv_rings[i][j], fv_rings[i + 1][j], fv_rings[i + 1][jn], fv_rings[i][jn], 0, flip=flip)
        add_clean_quad(fvent_bm, fv_rings[0][3], fv_rings[0][2], fv_rings[0][1], fv_rings[0][0], 0, flip=flip)
        add_clean_quad(fvent_bm, fv_rings[-1][0], fv_rings[-1][1], fv_rings[-1][2], fv_rings[-1][3], 0, flip=flip)

        # Signature N red accent lower fin tucked neatly along lower edge of fender garnish
        rd_ys = [-0.895, -0.790]
        rd_rings = []
        for yy in rd_ys:
            pf = body_profile_at_y(yy)
            x_in = pf["hw_crease"] - 0.004
            x_out = pf["hw_crease"] + 0.009
            z_b = pf["z_crease"] - 0.039
            pts_r = [
                Vector((sign * x_in, yy, z_b)),
                Vector((sign * x_out, yy, z_b)),
                Vector((sign * x_out, yy, z_b + 0.007)),
                Vector((sign * x_in, yy, z_b + 0.007)),
            ]
            rd_rings.append([fvent_bm.verts.new(pt) for pt in pts_r])
        for j in range(4):
            jn = (j + 1) % 4
            add_clean_quad(fvent_bm, rd_rings[0][j], rd_rings[1][j], rd_rings[1][jn], rd_rings[0][jn], 1, flip=flip)
        add_clean_quad(fvent_bm, rd_rings[0][3], rd_rings[0][2], rd_rings[0][1], rd_rings[0][0], 1, flip=flip)
        add_clean_quad(fvent_bm, rd_rings[1][0], rd_rings[1][1], rd_rings[1][2], rd_rings[1][3], 1, flip=flip)

        # Flush amber LED side repeater embedded cleanly along upper edge of fender garnish
        ml_ys = [-0.885, -0.805]
        ml_rings = []
        for yy in ml_ys:
            pf = body_profile_at_y(yy)
            x_in = pf["hw_crease"] + 0.001
            x_out = pf["hw_crease"] + 0.011
            z_b = pf["z_crease"] - 0.025
            pts_m = [
                Vector((sign * x_in, yy, z_b)),
                Vector((sign * x_out, yy, z_b)),
                Vector((sign * x_out, yy, z_b + 0.008)),
                Vector((sign * x_in, yy, z_b + 0.008)),
            ]
            ml_rings.append([mk_bm.verts.new(pt) for pt in pts_m])
        for j in range(4):
            jn = (j + 1) % 4
            add_clean_quad(mk_bm, ml_rings[0][j], ml_rings[1][j], ml_rings[1][jn], ml_rings[0][jn], 0, flip=flip)
        add_clean_quad(mk_bm, ml_rings[0][3], ml_rings[0][2], ml_rings[0][1], ml_rings[0][0], 0, flip=flip)
        add_clean_quad(mk_bm, ml_rings[1][0], ml_rings[1][1], ml_rings[1][2], ml_rings[1][3], 0, flip=flip)

    bmesh.ops.recalc_face_normals(fvent_bm, faces=fvent_bm.faces)
    bmesh.ops.recalc_face_normals(mk_bm, faces=mk_bm.faces)
    link_mesh("Fender_NSideVent", fvent_bm, [mats["gloss_black"], mats["accent_red"]], parent=body_group)
    link_mesh("MarkerLamps", mk_bm, mats["amber_lamp"], parent=body_group)

    # Inner Wheel Wells
    ww_bm = bmesh.new()
    for wy, zc, wr in [
        (WHEEL_FRONT_Y, WHEEL_RADIUS_F, ARCH_CUT_F - 0.004),
        (WHEEL_REAR_Y, WHEEL_RADIUS_R, ARCH_CUT_R - 0.004),
    ]:
        for sign in (1.0, -1.0):
            x_out = sign * 0.83
            x_in = sign * 0.42
            v_out, v_in = [], []
            for deg in ARCH_DEGS:
                ang = math.radians(deg)
                py = wy - wr * math.cos(ang)
                pz = max(0.215, zc + wr * math.sin(ang))
                v_out.append(ww_bm.verts.new(Vector((x_out, py, pz))))
                v_in.append(ww_bm.verts.new(Vector((x_in, py, pz))))
            for k in range(len(v_out) - 1):
                ww_bm.faces.new(
                    (v_out[k], v_in[k], v_in[k + 1], v_out[k + 1])
                    if sign > 0
                    else (v_out[k + 1], v_in[k + 1], v_in[k], v_out[k])
                )
            ww_bm.faces.new(list(reversed(v_in)) if sign > 0 else v_in)
    bmesh.ops.recalc_face_normals(ww_bm, faces=ww_bm.faces)
    link_mesh("WheelWells_Inner", ww_bm, mats["trim_dark"], parent=body_group)

    # -----------------------------------------------------------------------
    # Flush Chamfered Wheel Arches + Gloss-Black Lower Aero Side Skirts
    # (Edge-to-edge flush with CarBody_Main wheel arch cutouts — ZERO overlap!)
    # -----------------------------------------------------------------------
    wb_bm = bmesh.new()
    arch_cfgs = [
        (WHEEL_FRONT_Y, WHEEL_RADIUS_F, ARCH_CUT_F, ARCH_CHAMFER_F),
        (WHEEL_REAR_Y, WHEEL_RADIUS_R, ARCH_CUT_R, ARCH_CHAMFER_R),
    ]
    for yc, zc, r_cut, r_chamfer in arch_cfgs:
        for sign in (1.0, -1.0):
            flip = sign > 0
            wgrid = []
            for idx, deg in enumerate(ARCH_DEGS):
                ang = math.radians(deg)
                dy = -math.cos(ang)
                dz = math.sin(ang)
                yy_c = yc + r_chamfer * dy
                pa = body_profile_at_y(yy_c)
                crest = max(0.0, dz) ** 0.70
                if idx in (0, 10):
                    hw_outer = pa["hw_sill"] + 0.008
                elif idx in (1, 9):
                    hw_outer = pa["hw_rocker"] + 0.006
                elif idx in (2, 8):
                    hw_outer = pa["hw_undercut"] + 0.006
                else:
                    hw_outer = pa["hw_crease"] + 0.004 * crest

                hw_lip = hw_outer - 0.022
                hw_tuck = hw_lip - 0.042
                prof = [
                    (hw_tuck, r_cut),
                    (hw_lip, r_cut),
                    (hw_outer, r_chamfer),
                ]
                row = []
                for x_off, rr in prof:
                    yy = yc + rr * dy
                    zz = max(0.205, zc + rr * dz)
                    if idx in (0, 10):
                        zz = pa["z_sill"]
                    row.append(wb_bm.verts.new(Vector((sign * x_off, yy, zz))))
                wgrid.append(row)

            for i in range(len(wgrid) - 1):
                for j in range(len(wgrid[i]) - 1):
                    add_clean_quad(
                        wb_bm,
                        wgrid[i][j],
                        wgrid[i][j + 1],
                        wgrid[i + 1][j + 1],
                        wgrid[i + 1][j],
                        1 if j == 0 else 0,
                        flip=flip,
                    )

    # Sculpted Aero Lower Side Rocker Skirts + Upturned Rear Winglets + Signature Red Rocker Blade
    red_sk_bm = bmesh.new()
    sk_stations = [
        (-0.946, 0.008, 0.000),
        (-0.620, 0.020, 0.000),
        (-0.200, 0.022, 0.000),
        (0.250, 0.022, 0.000),
        (0.650, 0.022, 0.000),
        (0.810, 0.025, 0.022),
        (0.905, 0.028, 0.062),
        (0.952, 0.018, 0.078),
    ]
    for sign in (1.0, -1.0):
        flip = sign > 0
        sgrid = []
        for yy, flare_out, wing_lift in sk_stations:
            p = body_profile_at_y(yy)
            hw_sk = p["hw_rocker"] + 0.005
            pts = [
                (hw_sk - 0.095, 0.194),
                (hw_sk + flare_out, 0.196 + wing_lift * 0.15),
                (hw_sk + flare_out + 0.003, 0.228 + wing_lift * 0.82),
                (hw_sk + (0.004 + wing_lift * 0.18), 0.268 + wing_lift),
                (hw_sk - 0.055, 0.282 + wing_lift * 0.45),
            ]
            sgrid.append([wb_bm.verts.new(Vector((sign * px, yy, pz))) for px, pz in pts])
        for i in range(len(sgrid) - 1):
            for j in range(len(sgrid[i])):
                jn = (j + 1) % len(sgrid[i])
                add_clean_quad(wb_bm, sgrid[i][j], sgrid[i][jn], sgrid[i + 1][jn], sgrid[i + 1][j], 1, flip=flip)
        # Seal front & rear skirt end-caps cleanly
        for end_idx, end_flip in [(0, sign < 0), (-1, sign > 0)]:
            r = sgrid[end_idx]
            add_clean_tri(wb_bm, r[0], r[1], r[2], 1, flip=end_flip)
            add_clean_tri(wb_bm, r[0], r[2], r[3], 1, flip=end_flip)
            add_clean_tri(wb_bm, r[0], r[3], r[4], 1, flip=end_flip)

        # Signature i30 N Red Lower Side Skirt Pinstripe connecting front splitter to rear diffuser
        red_stations = [
            (-0.925, 0.012, 0.000),
            (-0.620, 0.022, 0.000),
            (-0.200, 0.024, 0.000),
            (0.250, 0.024, 0.000),
            (0.650, 0.024, 0.000),
            (0.810, 0.027, 0.018),
            (0.905, 0.030, 0.048),
            (0.942, 0.024, 0.062),
        ]
        rgrid = []
        for yy, flare_out, wing_lift in red_stations:
            p = body_profile_at_y(yy)
            hw_sk = p["hw_rocker"] + 0.005
            x_in = hw_sk + flare_out - 0.010
            x_out = hw_sk + flare_out + 0.004
            zb = 0.202 + wing_lift * 0.45
            zt = zb + 0.013
            pts_rd = [
                (x_in, zb),
                (x_out, zb),
                (x_out, zt),
                (x_in, zt),
            ]
            rgrid.append([red_sk_bm.verts.new(Vector((sign * px, yy, pz))) for px, pz in pts_rd])
        for i in range(len(rgrid) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                add_clean_quad(red_sk_bm, rgrid[i][j], rgrid[i][jn], rgrid[i + 1][jn], rgrid[i + 1][j], 0, flip=flip)
        add_clean_quad(red_sk_bm, rgrid[0][3], rgrid[0][2], rgrid[0][1], rgrid[0][0], 0, flip=(sign < 0))
        add_clean_quad(red_sk_bm, rgrid[-1][0], rgrid[-1][1], rgrid[-1][2], rgrid[-1][3], 0, flip=(sign > 0))

    bmesh.ops.remove_doubles(wb_bm, verts=wb_bm.verts, dist=0.0002)
    bmesh.ops.recalc_face_normals(wb_bm, faces=wb_bm.faces)
    link_mesh("Widebody_Flares", wb_bm, [mats["paint"], mats["gloss_black"]], parent=body_group, smooth_angle_deg=None)

    bmesh.ops.recalc_face_normals(red_sk_bm, faces=red_sk_bm.faces)
    link_mesh("SideSkirt_RedAccent", red_sk_bm, mats["accent_red"], parent=body_group)

    return body_group, hood_pivot


# ---------------------------------------------------------------------------
# Sport Interior Cabin + Floating Infotainment + Flat-Bottom Sport Wheel
# ---------------------------------------------------------------------------
def build_interior(mats, root):
    int_group = create_empty("InteriorGroup", (0, 0, 0), root)

    s_bm = bmesh.new()
    for sx in (-0.34, 0.34):
        r1 = bmesh.ops.create_cube(s_bm, size=1.0)
        bmesh.ops.scale(s_bm, vec=(0.45, 0.48, 0.11), verts=r1["verts"])
        bmesh.ops.translate(s_bm, vec=(sx, -0.02, 0.35), verts=r1["verts"])
        r2 = bmesh.ops.create_cube(s_bm, size=1.0)
        bmesh.ops.scale(s_bm, vec=(0.43, 0.11, 0.56), verts=r2["verts"])
        bmesh.ops.rotate(s_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-16), 3, "X"), verts=r2["verts"])
        bmesh.ops.translate(s_bm, vec=(sx, 0.22, 0.62), verts=r2["verts"])
        r3 = bmesh.ops.create_cube(s_bm, size=1.0)
        bmesh.ops.scale(s_bm, vec=(0.20, 0.08, 0.14), verts=r3["verts"])
        bmesh.ops.translate(s_bm, vec=(sx, 0.29, 0.94), verts=r3["verts"])

    rb1 = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(1.22, 0.44, 0.13), verts=rb1["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, 0.88, 0.38), verts=rb1["verts"])
    rb2 = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(1.22, 0.12, 0.48), verts=rb2["verts"])
    bmesh.ops.rotate(s_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-18), 3, "X"), verts=rb2["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, 1.12, 0.62), verts=rb2["verts"])

    db = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(1.32, 0.30, 0.20), verts=db["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, -0.64, 0.80), verts=db["verts"])

    cc = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(0.18, 0.84, 0.18), verts=cc["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, -0.26, 0.36), verts=cc["verts"])

    scr = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(0.22, 0.025, 0.13), verts=scr["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, -0.54, 0.95), verts=scr["verts"])

    link_mesh("Cabin_Seats_And_Dash", s_bm, mats["interior"], parent=int_group)

    # Sealed dark matte interior cockpit liner (firewall, sill ledges, rear door/quarter walls, cargo bay & headliner)
    liner_bm = bmesh.new()

    def add_liner_box(size_xyz, loc_xyz):
        res = bmesh.ops.create_cube(liner_bm, size=1.0)
        bmesh.ops.scale(liner_bm, vec=size_xyz, verts=res["verts"])
        bmesh.ops.translate(liner_bm, vec=loc_xyz, verts=res["verts"])

    add_liner_box((1.38, 0.03, 0.64), (0.0, -0.80, 0.55))
    for sign in (1.0, -1.0):
        add_liner_box((0.03, 1.12, 0.08), (sign * 0.71, -0.26, 0.265))
        add_liner_box((0.03, 0.64, 0.69), (sign * 0.695, 0.62, 0.575))
        add_liner_box((0.03, 0.42, 0.26), (sign * 0.67, 1.15, 0.79))
        add_liner_box((0.03, 0.36, 0.24), (sign * 0.60, 1.54, 0.78))
        add_liner_box((0.03, 0.78, 0.45), (sign * 0.415, 1.33, 0.455))
    add_liner_box((0.84, 0.86, 0.03), (0.0, 1.39, 0.235))
    add_liner_box((1.18, 0.74, 0.026), (0.0, 1.43, 0.65))
    add_liner_box((1.04, 0.03, 0.52), (0.0, 1.78, 0.64))

    hl_stations = [
        (-0.20, 0.50, 1.294, 1.272),
        (0.34, 0.51, 1.322, 1.292),
        (0.96, 0.49, 1.288, 1.258),
        (1.42, 0.45, 1.222, 1.194),
    ]
    hl_rows = []
    for hy, hw, zc, ze in hl_stations:
        hl_rows.append([
            liner_bm.verts.new(Vector((-hw, hy, ze))),
            liner_bm.verts.new(Vector((0.0, hy, zc))),
            liner_bm.verts.new(Vector((hw, hy, ze))),
        ])
    for i in range(len(hl_rows) - 1):
        add_clean_quad(liner_bm, hl_rows[i][0], hl_rows[i + 1][0], hl_rows[i + 1][1], hl_rows[i][1], 0)
        add_clean_quad(liner_bm, hl_rows[i][1], hl_rows[i + 1][1], hl_rows[i + 1][2], hl_rows[i][2], 0)

    bmesh.ops.recalc_face_normals(liner_bm, faces=liner_bm.faces)
    link_mesh("Cabin_InteriorShell", liner_bm, mats["interior_liner"], parent=int_group)

    sh_bm = bmesh.new()
    r_rod = bmesh.ops.create_cone(sh_bm, cap_ends=True, segments=6, radius1=0.013, radius2=0.013, depth=0.18)
    bmesh.ops.translate(sh_bm, vec=(0.0, -0.24, 0.52), verts=r_rod["verts"])
    link_mesh("Sport_Shifter", sh_bm, mats["chrome"], parent=int_group)

    sw_pivot = create_empty("SteeringWheelPivot", (0.34, -0.46, 0.82), int_group)
    sw_pivot.rotation_euler = Euler((math.radians(68), 0, 0), "XYZ")

    col_bm = bmesh.new()
    bmesh.ops.create_cone(col_bm, cap_ends=True, segments=6, radius1=0.026, radius2=0.024, depth=0.22)
    bmesh.ops.translate(col_bm, vec=(0, 0, -0.11), verts=col_bm.verts)
    link_mesh("Steering_Column", col_bm, mats["trim_dark"], parent=sw_pivot)

    rim_bm = bmesh.new()
    segs = 14
    r_major, r_minor = 0.165, 0.016
    ring_verts = []
    for i in range(segs):
        a = (2 * math.pi * i) / segs
        ca, sa = math.cos(a), math.sin(a)
        sub_ring = []
        for j in range(6):
            b = (2 * math.pi * j) / 6
            rr = r_major + r_minor * math.cos(b)
            zz = r_minor * math.sin(b)
            py = rr * sa
            if py < -0.135:
                py = -0.135
            sub_ring.append(rim_bm.verts.new(Vector((rr * ca, py, zz))))
        ring_verts.append(sub_ring)
    for i in range(segs):
        inext = (i + 1) % segs
        for j in range(6):
            jnext = (j + 1) % 6
            rim_bm.faces.new((ring_verts[i][j], ring_verts[inext][j], ring_verts[inext][jnext], ring_verts[i][jnext]))
    link_mesh("SteeringWheel_Rim", rim_bm, mats["trim_dark"], parent=sw_pivot)

    spk_bm = bmesh.new()
    bmesh.ops.create_cone(spk_bm, cap_ends=True, segments=8, radius1=0.036, radius2=0.032, depth=0.032)
    for ang in (0, 180, -90):
        res = bmesh.ops.create_cube(spk_bm, size=1.0)
        bmesh.ops.scale(spk_bm, vec=(0.14, 0.028, 0.008), verts=res["verts"])
        bmesh.ops.translate(spk_bm, vec=(0.08, 0, 0), verts=res["verts"])
        bmesh.ops.rotate(spk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(ang), 3, "Z"), verts=res["verts"])
    link_mesh("SteeringWheel_Spokes", spk_bm, mats["cast_alu"], parent=sw_pivot)

    return int_group


# ---------------------------------------------------------------------------
# Unibody Chassis, Transverse 2.0T I4 Engine, Intercooler, Exhaust & Halfshafts
# ---------------------------------------------------------------------------
def build_chassis_engine_drivetrain(mats, root):
    mech_group = create_empty("MechanicsGroup", (0, 0, 0), root)

    ch_bm = bmesh.new()
    fp = bmesh.ops.create_cube(ch_bm, size=1.0)
    bmesh.ops.scale(ch_bm, vec=(1.32, 2.20, 0.032), verts=fp["verts"])
    bmesh.ops.translate(ch_bm, vec=(0, 0.05, 0.21), verts=fp["verts"])
    for rx in (-0.38, 0.38):
        rr = bmesh.ops.create_cube(ch_bm, size=1.0)
        bmesh.ops.scale(ch_bm, vec=(0.068, 3.48, 0.085), verts=rr["verts"])
        bmesh.ops.translate(ch_bm, vec=(rx, -0.09, 0.235), verts=rr["verts"])
    for cy, cz, cw in [(-1.82, 0.42, 1.02), (-1.32, 0.26, 0.96), (-0.90, 0.54, 1.24), (1.33, 0.29, 0.96)]:
        cm = bmesh.ops.create_cube(ch_bm, size=1.0)
        bmesh.ops.scale(ch_bm, vec=(cw, 0.055, 0.13 if cy != -0.90 else 0.48), verts=cm["verts"])
        bmesh.ops.translate(ch_bm, vec=(0, cy, cz), verts=cm["verts"])
    rad = bmesh.ops.create_cube(ch_bm, size=1.0)
    bmesh.ops.scale(ch_bm, vec=(0.72, 0.070, 0.38), verts=rad["verts"])
    bmesh.ops.translate(ch_bm, vec=(0, -1.78, 0.46), verts=rad["verts"])
    link_mesh("Chassis_Frame", ch_bm, mats["chassis"], parent=mech_group)

    eng_pivot = create_empty("EngineAssembly", (0.0, -1.32, 0.46), mech_group)

    ebm = bmesh.new()
    blk = bmesh.ops.create_cube(ebm, size=1.0)
    bmesh.ops.scale(ebm, vec=(0.46, 0.30, 0.28), verts=blk["verts"])
    bmesh.ops.translate(ebm, vec=(-0.10, 0.0, 0.0), verts=blk["verts"])
    gbx = bmesh.ops.create_cube(ebm, size=1.0)
    bmesh.ops.scale(ebm, vec=(0.24, 0.26, 0.24), verts=gbx["verts"])
    bmesh.ops.translate(ebm, vec=(0.24, 0.0, -0.02), verts=gbx["verts"])
    link_mesh("I4_EngineBlock", ebm, mats["cast_alu"], parent=eng_pivot)

    vbm = bmesh.new()
    vc = bmesh.ops.create_cube(vbm, size=1.0)
    bmesh.ops.scale(vbm, vec=(0.44, 0.24, 0.070), verts=vc["verts"])
    bmesh.ops.translate(vbm, vec=(-0.10, 0.0, 0.155), verts=vc["verts"])
    link_mesh("I4_TurboValveCover", vbm, mats["turbo_red"], parent=eng_pivot)

    ibm = bmesh.new()
    pl = bmesh.ops.create_cube(ibm, size=1.0)
    bmesh.ops.scale(ibm, vec=(0.40, 0.12, 0.10), verts=pl["verts"])
    bmesh.ops.translate(ibm, vec=(-0.10, -0.17, 0.12), verts=pl["verts"])
    abx = bmesh.ops.create_cube(ibm, size=1.0)
    bmesh.ops.scale(ibm, vec=(0.22, 0.20, 0.14), verts=abx["verts"])
    bmesh.ops.translate(ibm, vec=(0.24, -0.16, 0.14), verts=abx["verts"])
    trb = bmesh.ops.create_cone(ibm, cap_ends=True, segments=10, radius1=0.072, radius2=0.072, depth=0.085)
    bmesh.ops.rotate(ibm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=trb["verts"])
    bmesh.ops.translate(ibm, vec=(-0.12, 0.21, 0.09), verts=trb["verts"])
    link_mesh("I4_IntakeAndTurbo", ibm, mats["trim_dark"], parent=eng_pivot)

    fan_pivot = create_empty("EngineFanPivot", (0.0, -0.39, 0.04), eng_pivot)
    fbm = bmesh.new()
    bmesh.ops.create_cone(fbm, cap_ends=True, segments=8, radius1=0.036, radius2=0.036, depth=0.035)
    bmesh.ops.rotate(fbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=fbm.verts)
    for b_idx in range(6):
        bl = bmesh.ops.create_cube(fbm, size=1.0)
        bmesh.ops.scale(fbm, vec=(0.13, 0.010, 0.038), verts=bl["verts"])
        bmesh.ops.rotate(fbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(30), 3, "X"), verts=bl["verts"])
        bmesh.ops.translate(fbm, vec=(0.09, 0, 0), verts=bl["verts"])
        bmesh.ops.rotate(fbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(b_idx * 60), 3, "Y"), verts=bl["verts"])
    link_mesh("Engine_CoolingFan", fbm, mats["trim_dark"], parent=fan_pivot)

    ex_bm = bmesh.new()

    def add_pipe(pts, radius=0.025, segs=6):
        prev_ring = None
        for idx, pt in enumerate(pts):
            tangent = (pts[idx + 1] - pt).normalized() if idx < len(pts) - 1 else (pt - pts[idx - 1]).normalized()
            quat = tangent.to_track_quat("Z", "Y")
            ring = [
                ex_bm.verts.new(
                    pt + (quat @ Vector((radius * math.cos(2 * math.pi * k / segs), radius * math.sin(2 * math.pi * k / segs), 0)))
                )
                for k in range(segs)
            ]
            if prev_ring is not None:
                for k in range(segs):
                    kn = (k + 1) % segs
                    ex_bm.faces.new((prev_ring[k], prev_ring[kn], ring[kn], ring[k]))
            prev_ring = ring

    add_pipe(
        [
            Vector((-0.10, -1.06, 0.42)),
            Vector((0.0, -0.78, 0.21)),
            Vector((0.0, 0.85, 0.20)),
            Vector((0.0, 1.36, 0.24)),
            Vector((0.0, 1.60, 0.265)),
        ],
        radius=0.028,
        segs=6,
    )
    bmesh.ops.recalc_face_normals(ex_bm, faces=ex_bm.faces)
    link_mesh("Exhaust_Midpipe", ex_bm, mats["exhaust_steel"], parent=mech_group)

    muf_bm = bmesh.new()
    muf = bmesh.ops.create_cone(muf_bm, cap_ends=True, segments=8, radius1=0.085, radius2=0.085, depth=0.92)
    bmesh.ops.rotate(muf_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=muf["verts"])
    bmesh.ops.scale(muf_bm, vec=(1.0, 1.30, 0.65), verts=muf["verts"])
    bmesh.ops.translate(muf_bm, vec=(0.0, 1.66, 0.265), verts=muf["verts"])
    link_mesh("Exhaust_RearMuffler", muf_bm, mats["exhaust_steel"], parent=mech_group)

    ds_pivot = create_empty("DriveshaftPivot", (0.0, 0.42, 0.28), mech_group)
    ds_bm = bmesh.new()
    bmesh.ops.create_cone(ds_bm, cap_ends=True, segments=6, radius1=0.025, radius2=0.025, depth=1.10)
    bmesh.ops.rotate(ds_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=ds_bm.verts)
    bmesh.ops.translate(ds_bm, vec=(0.0, -1.74, 0.06), verts=ds_bm.verts)
    link_mesh("Front_Halfshafts", ds_bm, mats["chassis"], parent=ds_pivot)

    return mech_group


# ---------------------------------------------------------------------------
# Suspension & Bi-Color 5-Twin-Spoke (Y-Split) Hot Hatch Alloy Wheels
# ---------------------------------------------------------------------------
def create_hothatch_wheel(name, mats, parent, radius=0.335, width=0.235, is_left=True):
    sign = 1.0 if is_left else -1.0
    wheel_spin = create_empty(name, (0, 0, 0), parent)

    t_bm = bmesh.new()
    r_rim = radius * 0.755
    r_outer = radius
    hw = width * 0.5
    prof = [
        (r_rim, -hw * 0.88),
        (r_rim + 0.016, -hw * 0.99),
        (r_outer - 0.016, -hw * 0.97),
        (r_outer, -hw * 0.84),
        (r_outer, hw * 0.84),
        (r_outer - 0.016, hw * 0.97),
        (r_rim + 0.016, hw * 0.99),
        (r_rim, hw * 0.88),
    ]
    segs = 32
    rings = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        rings.append([t_bm.verts.new(Vector((xx, rr * ca, rr * sa))) for rr, xx in prof])
    for i in range(segs):
        inext = (i + 1) % segs
        for j in range(len(prof)):
            jn = (j + 1) % len(prof)
            t_bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jn], rings[i][jn]))
    bmesh.ops.recalc_face_normals(t_bm, faces=t_bm.faces)
    link_mesh(name + "_WideTire", t_bm, mats["rubber"], parent=wheel_spin, smooth_angle_deg=42)

    rim_bm = bmesh.new()
    outer_face_x = sign * (hw * 0.94)
    step_x = sign * (hw * 0.62)
    rim_prof = [
        (r_rim + 0.005, outer_face_x),
        (r_rim - 0.013, outer_face_x),
        (r_rim - 0.019, step_x),
        (r_rim - 0.019, -sign * (hw * 0.78)),
        (r_rim + 0.005, -sign * (hw * 0.86)),
        (r_rim - 0.008, -sign * (hw * 0.86)),
        (r_rim - 0.027, -sign * (hw * 0.76)),
        (r_rim - 0.027, step_x),
        (r_rim - 0.003, sign * (hw * 0.78)),
    ]
    rrings = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        rrings.append([rim_bm.verts.new(Vector((xx, rr * ca, rr * sa))) for rr, xx in rim_prof])
    for i in range(segs):
        inext = (i + 1) % segs
        for j in range(len(rim_prof)):
            jn = (j + 1) % len(rim_prof)
            rim_bm.faces.new((rrings[i][j], rrings[inext][j], rrings[inext][jn], rrings[i][jn]))
    bmesh.ops.recalc_face_normals(rim_bm, faces=rim_bm.faces)
    link_mesh(name + "_AlloyBarrel", rim_bm, mats["cast_alu"], parent=wheel_spin, smooth_angle_deg=42)

    spk_bm = bmesh.new()
    dark_bm = bmesh.new()
    lug_bm = bmesh.new()
    hub_x = sign * (hw * 0.65)

    # Center cap dark base + crisp red N-line center cap bezel
    cap = bmesh.ops.create_cone(dark_bm, cap_ends=True, segments=16, radius1=0.056, radius2=0.050, depth=0.028)
    bmesh.ops.rotate(dark_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=cap["verts"])
    bmesh.ops.translate(dark_bm, vec=(hub_x + sign * 0.014, 0, 0), verts=cap["verts"])

    cap_ring = bmesh.ops.create_cone(lug_bm, cap_ends=True, segments=16, radius1=0.030, radius2=0.026, depth=0.010)
    bmesh.ops.rotate(lug_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=cap_ring["verts"])
    bmesh.ops.translate(lug_bm, vec=(hub_x + sign * 0.026, 0, 0), verts=cap_ring["verts"])
    for f in lug_bm.faces:
        if all(v in cap_ring["verts"] for v in f.verts):
            f.material_index = 1

    # Sculpted 5-twin-spoke diamond-cut Y-split alloy spokes + dark machined pockets
    r_hub = 0.050
    r_tip = r_rim - 0.012
    r_mid1 = r_hub + (r_tip - r_hub) * 0.36
    r_mid2 = r_hub + (r_tip - r_hub) * 0.72
    for k in range(5):
        base_ang = math.radians(k * 72)
        rot_spoke = Matrix.Rotation(base_ang, 3, "X")
        for s_side in (-1.0, 1.0):
            # Machined outer Y-spoke blade widening cleanly from hub into rim lip
            sp_slices = [
                (r_hub, s_side * 0.010, s_side * 0.024, 0.004, 0.020),
                (r_mid1, s_side * 0.012, s_side * 0.025, 0.008, 0.024),
                (r_mid2, s_side * 0.024, s_side * 0.036, 0.012, 0.027),
                (r_tip, s_side * 0.038, s_side * 0.050, 0.014, 0.028),
            ]
            sp_rings = []
            for rr, y0, y1, xin, xout in sp_slices:
                ya, yb = min(y0, y1), max(y0, y1)
                pts_sp = [
                    Vector((hub_x + sign * xin, ya, rr)),
                    Vector((hub_x + sign * xout, ya * 0.90 + yb * 0.10, rr)),
                    Vector((hub_x + sign * xout, yb * 0.90 + ya * 0.10, rr)),
                    Vector((hub_x + sign * xin, yb, rr)),
                ]
                sp_rings.append([spk_bm.verts.new(rot_spoke @ pt) for pt in pts_sp])
            for i in range(len(sp_rings) - 1):
                for j in range(4):
                    jn = (j + 1) % 4
                    add_clean_quad(spk_bm, sp_rings[i][j], sp_rings[i + 1][j], sp_rings[i + 1][jn], sp_rings[i][jn], 0, flip=(sign < 0))
            add_clean_quad(spk_bm, sp_rings[0][3], sp_rings[0][2], sp_rings[0][1], sp_rings[0][0], 0, flip=(sign < 0))
            add_clean_quad(spk_bm, sp_rings[-1][0], sp_rings[-1][1], sp_rings[-1][2], sp_rings[-1][3], 0, flip=(sign < 0))

            # Gloss-dark backing pocket slightly wider than machined spoke face
            dk_slices = [
                (r_hub, s_side * 0.007, s_side * 0.028, -0.006, 0.007),
                (r_mid1, s_side * 0.009, s_side * 0.029, -0.004, 0.010),
                (r_mid2, s_side * 0.020, s_side * 0.041, -0.002, 0.014),
                (r_tip, s_side * 0.034, s_side * 0.056, 0.000, 0.016),
            ]
            dk_rings = []
            for rr, y0, y1, xin, xout in dk_slices:
                ya, yb = min(y0, y1), max(y0, y1)
                pts_dk = [
                    Vector((hub_x + sign * xin, ya, rr)),
                    Vector((hub_x + sign * xout, ya, rr)),
                    Vector((hub_x + sign * xout, yb, rr)),
                    Vector((hub_x + sign * xin, yb, rr)),
                ]
                dk_rings.append([dark_bm.verts.new(rot_spoke @ pt) for pt in pts_dk])
            for i in range(len(dk_rings) - 1):
                for j in range(4):
                    jn = (j + 1) % 4
                    add_clean_quad(dark_bm, dk_rings[i][j], dk_rings[i + 1][j], dk_rings[i + 1][jn], dk_rings[i][jn], 0, flip=(sign < 0))
            add_clean_quad(dark_bm, dk_rings[0][3], dk_rings[0][2], dk_rings[0][1], dk_rings[0][0], 0, flip=(sign < 0))
            add_clean_quad(dark_bm, dk_rings[-1][0], dk_rings[-1][1], dk_rings[-1][2], dk_rings[-1][3], 0, flip=(sign < 0))

    for k in range(5):
        lug_ang = math.radians(k * 72 + 36)
        lug = bmesh.ops.create_cone(lug_bm, cap_ends=True, segments=6, radius1=0.008, radius2=0.008, depth=0.018)
        bmesh.ops.rotate(lug_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=lug["verts"])
        bmesh.ops.translate(
            lug_bm,
            vec=(hub_x + sign * 0.025, 0.038 * math.sin(lug_ang), 0.038 * math.cos(lug_ang)),
            verts=lug["verts"],
        )

    bmesh.ops.recalc_face_normals(spk_bm, faces=spk_bm.faces)
    bmesh.ops.recalc_face_normals(dark_bm, faces=dark_bm.faces)
    bmesh.ops.recalc_face_normals(lug_bm, faces=lug_bm.faces)
    link_mesh(name + "_AlloySpokes", spk_bm, mats["cast_alu"], parent=wheel_spin)
    link_mesh(name + "_DarkPockets", dark_bm, mats["wheel_dark"], parent=wheel_spin)
    link_mesh(name + "_LugNuts", lug_bm, [mats["chrome"], mats["caliper_red"]], parent=wheel_spin)

    rot_bm = bmesh.new()
    rot = bmesh.ops.create_cone(rot_bm, cap_ends=True, segments=24, radius1=0.194, radius2=0.194, depth=0.024)
    bmesh.ops.rotate(rot_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=rot["verts"])
    bmesh.ops.translate(rot_bm, vec=(sign * (hw * 0.22), 0, 0), verts=rot["verts"])
    link_mesh(name + "_BigRotor", rot_bm, mats["brake_rotor"], parent=wheel_spin)

    return wheel_spin


def build_suspension_and_wheels(mats, root):
    susp_group = create_empty("SuspensionAndWheels", (0, 0, 0), root)

    for tag, sign in [("FL", 1.0), ("FR", -1.0)]:
        susp_travel = create_empty(
            f"Suspension_{tag}", (sign * WHEEL_TRACK_FRONT, WHEEL_FRONT_Y, WHEEL_RADIUS_F), susp_group
        )

        arm_bm = bmesh.new()
        arm = bmesh.ops.create_cube(arm_bm, size=1.0)
        bmesh.ops.scale(arm_bm, vec=(0.34, 0.14, 0.026), verts=arm["verts"])
        bmesh.ops.translate(arm_bm, vec=(-sign * 0.20, 0.0, -0.09), verts=arm["verts"])
        strut = bmesh.ops.create_cone(arm_bm, cap_ends=True, segments=8, radius1=0.026, radius2=0.026, depth=0.38)
        bmesh.ops.rotate(arm_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -10), 3, "Y"), verts=strut["verts"])
        bmesh.ops.translate(arm_bm, vec=(-sign * 0.14, 0.0, 0.18), verts=strut["verts"])
        link_mesh(f"ControlArms_{tag}", arm_bm, mats["chassis"], parent=susp_travel)

        coil_bm = bmesh.new()
        for k in range(5):
            ring = bmesh.ops.create_cone(coil_bm, cap_ends=False, segments=6, radius1=0.042, radius2=0.042, depth=0.015)
            bmesh.ops.translate(coil_bm, vec=(-sign * 0.14, 0.0, 0.08 + k * 0.042), verts=ring["verts"])
        link_mesh(f"CoilSpring_{tag}", coil_bm, mats["coil_blue"], parent=susp_travel)

        steer_knuckle = create_empty(f"SteerKnuckle_{tag}", (0, 0, 0), susp_travel)

        cal_bm = bmesh.new()
        bmesh.ops.create_cube(cal_bm, size=1.0)
        bmesh.ops.scale(cal_bm, vec=(0.058, 0.092, 0.138), verts=cal_bm.verts)
        bmesh.ops.rotate(cal_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(12), 3, "X"), verts=cal_bm.verts)
        bmesh.ops.translate(cal_bm, vec=(sign * 0.026, 0.128, 0.026), verts=cal_bm.verts)
        link_mesh(f"BrakeCaliper_{tag}", cal_bm, mats["caliper_red"], parent=steer_knuckle)

        create_hothatch_wheel(
            f"Wheel_{tag}", mats, steer_knuckle, radius=WHEEL_RADIUS_F, width=0.235, is_left=(sign > 0)
        )

    rear_axle_pivot = create_empty("RearAxleAssembly", (0, WHEEL_REAR_Y, WHEEL_RADIUS_R), susp_group)
    ax_bm = bmesh.new()
    tube = bmesh.ops.create_cone(ax_bm, cap_ends=True, segments=8, radius1=0.036, radius2=0.036, depth=1.34)
    bmesh.ops.rotate(ax_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=tube["verts"])
    link_mesh("Rear_MultiLinkBeam", ax_bm, mats["chassis"], parent=rear_axle_pivot)

    for tag, sign in [("RL", 1.0), ("RR", -1.0)]:
        susp_rear = create_empty(
            f"Suspension_{tag}", (sign * WHEEL_TRACK_REAR, WHEEL_REAR_Y, WHEEL_RADIUS_R), susp_group
        )
        cal_bm = bmesh.new()
        bmesh.ops.create_cube(cal_bm, size=1.0)
        bmesh.ops.scale(cal_bm, vec=(0.056, 0.084, 0.126), verts=cal_bm.verts)
        bmesh.ops.rotate(cal_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-12), 3, "X"), verts=cal_bm.verts)
        bmesh.ops.translate(cal_bm, vec=(sign * 0.026, -0.124, 0.026), verts=cal_bm.verts)
        link_mesh(f"BrakeCaliper_{tag}", cal_bm, mats["caliper_red"], parent=susp_rear)

        create_hothatch_wheel(
            f"Wheel_{tag}", mats, susp_rear, radius=WHEEL_RADIUS_R, width=0.235, is_left=(sign > 0)
        )


def setup_studio_preview_scene():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.use_denoising = False
    scene.cycles.samples = 14
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540

    scene.render.use_freestyle = True
    scene.render.line_thickness = 1.0
    vl = bpy.context.view_layer
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    fs.crease_angle = math.radians(32)
    ls = fs.linesets[0]
    if ls.linestyle is None:
        ls.linestyle = bpy.data.linestyles.new("CreaseLine")
    ls.select_edge_mark = False
    ls.select_silhouette = True
    ls.select_border = True
    ls.select_crease = True
    ls.linestyle.color = (0.04, 0.045, 0.06)
    ls.linestyle.thickness = 1.15
    ls.linestyle.alpha = 0.78

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.14, 0.145, 0.155, 1.0)
    bg.inputs["Strength"].default_value = 1.0

    studio_col = bpy.data.collections.new("StudioPreviewOnly")
    bpy.context.scene.collection.children.link(studio_col)

    floor_bm = bmesh.new()
    bmesh.ops.create_grid(floor_bm, x_segments=8, y_segments=8, size=10.0)
    f_mesh = bpy.data.meshes.new("StudioFloor_Mesh")
    floor_bm.to_mesh(f_mesh)
    floor_bm.free()
    f_mat = make_material("StudioFloor_Mat", (0.16, 0.165, 0.175), metallic=0.05, roughness=0.55)
    f_obj = bpy.data.objects.new("StudioFloor", f_mesh)
    f_obj.data.materials.append(f_mat)
    studio_col.objects.link(f_obj)

    def add_area_light(name, loc, target, energy, size, color=(1, 1, 1)):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = loc
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        studio_col.objects.link(lobj)

    add_area_light("Key_Overhead", (0.0, -0.4, 5.4), (0, 0, 0.6), 520, 6.5, (1.0, 0.98, 0.96))
    add_area_light("Key_FrontLeft", (5.2, -5.0, 2.8), (0, -0.2, 0.55), 540, 4.4, (1.0, 0.97, 0.94))
    add_area_light("Fill_FrontRight", (-5.2, -4.6, 2.5), (0, -0.2, 0.55), 420, 4.6, (0.94, 0.97, 1.0))
    add_area_light("Rim_RearRight", (-4.8, 5.0, 2.8), (0, 0.2, 0.65), 480, 4.4, (0.94, 0.97, 1.0))
    add_area_light("Fill_RearLeft", (4.8, 4.8, 2.6), (0, 0.2, 0.60), 420, 4.4, (1.0, 0.97, 0.94))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 50
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    studio_col.objects.link(cam_obj)
    scene.camera = cam_obj
    return studio_col, cam_obj


def look_at(obj, loc, target):
    obj.location = loc
    direction = Vector(target) - Vector(loc)
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def main():
    clear_scene()
    mats = create_materials()
    car_root = create_empty("HotHatch_i30_Root", (0, 0, 0))

    body_group, _ = build_body_and_panels(mats, car_root)
    int_group = build_interior(mats, car_root)
    mech_group = build_chassis_engine_drivetrain(mats, car_root)
    build_suspension_and_wheels(mats, car_root)

    for grp in (body_group, int_group, mech_group):
        grp.location.z = -0.035

    total_verts = 0
    total_faces = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            total_verts += len(obj.data.vertices)
            total_faces += len(obj.data.polygons)
    print(f"HOTHATCH_STATS verts={total_verts} faces={total_faces}")

    os.makedirs("public/models", exist_ok=True)
    os.makedirs("godot_project/assets", exist_ok=True)
    os.makedirs("public/assets", exist_ok=True)

    blend_path = os.path.abspath("public/models/i30_hothatch.blend")
    glb_path = os.path.abspath("public/models/i30_hothatch.glb")
    godot_glb_path = os.path.abspath("godot_project/assets/i30_hothatch.glb")

    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    shutil.copyfile(glb_path, godot_glb_path)
    print("EXPORTED_HOTHATCH_GLB_SUCCESS to public and godot assets")

    _, cam = setup_studio_preview_scene()

    cam.data.type = "PERSP"
    cam.data.lens = 48
    look_at(cam, (-4.8, -5.1, 2.25), (0.0, 0.0, 0.62))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/i30_preview_front.png")
    bpy.ops.render.render(write_still=True)

    look_at(cam, (4.8, 5.1, 2.30), (0.0, 0.05, 0.62))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/i30_preview_rear.png")
    bpy.ops.render.render(write_still=True)

    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.65
    look_at(cam, (0.0, -6.5, 0.68), (0.0, 0.0, 0.68))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/i30_preview_ortho_front.png")
    bpy.ops.render.render(write_still=True)

    look_at(cam, (0.0, 6.5, 0.68), (0.0, 0.0, 0.68))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/i30_preview_ortho_rear.png")
    bpy.ops.render.render(write_still=True)

    cam.data.ortho_scale = 5.0
    look_at(cam, (6.5, 0.0, 0.68), (0.0, 0.0, 0.68))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/i30_preview_side.png")
    bpy.ops.render.render(write_still=True)

    cam.data.ortho_scale = 5.0
    look_at(cam, (0.0, 0.0, 7.5), (0.0, 0.0, 0.0))
    cam.rotation_euler = Euler((0.0, 0.0, math.radians(-90)), "XYZ")
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/i30_preview_top.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
