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
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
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
    """Link a mesh with either flat low-poly shading or crease-preserving auto-smooth normals."""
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


def create_materials():
    mats = {}
    # Rich low-poly satin-crimson matching reference illustration (stays saturated in sunlight)
    mats["paint"] = make_material(
        "CarPaint_Crimson",
        base_color=(0.245, 0.015, 0.017),
        metallic=0.14,
        roughness=0.38,
        clearcoat=0.20,
        clearcoat_roughness=0.22,
    )
    # Dark charcoal-slate matte racing stripes
    mats["stripe"] = make_material(
        "RacingStripe_SatinBlack",
        base_color=(0.028, 0.031, 0.038),
        metallic=0.06,
        roughness=0.52,
        clearcoat=0.06,
        clearcoat_roughness=0.36,
    )
    mats["chrome"] = make_material(
        "Chrome_Mirror",
        base_color=(0.84, 0.87, 0.91),
        metallic=0.92,
        roughness=0.16,
    )
    mats["trim_dark"] = make_material(
        "Trim_DarkAnodized",
        base_color=(0.024, 0.026, 0.032),
        metallic=0.20,
        roughness=0.50,
    )
    mats["chassis"] = make_material(
        "Chassis_Steel",
        base_color=(0.055, 0.058, 0.064),
        metallic=0.65,
        roughness=0.52,
    )
    mats["rubber"] = make_material(
        "Tire_Rubber",
        base_color=(0.022, 0.024, 0.029),
        metallic=0.02,
        roughness=0.82,
    )
    # Dark charcoal-slate tinted glass matching reference (clean uniform tint across all angles)
    mats["glass"] = make_material(
        "Cabin_Glass",
        base_color=(0.012, 0.016, 0.024),
        metallic=0.02,
        roughness=0.42,
        clearcoat=0.05,
        clearcoat_roughness=0.28,
        alpha=0.98,
    )
    bsdf_glass = mats["glass"].node_tree.nodes.get("Principled BSDF")
    if bsdf_glass and "Specular" in bsdf_glass.inputs:
        bsdf_glass.inputs["Specular"].default_value = 0.14
    mats["interior"] = make_material(
        "Interior_Vinyl",
        base_color=(0.045, 0.045, 0.050),
        metallic=0.05,
        roughness=0.68,
    )
    mats["wood_wheel"] = make_material(
        "Steering_Walnut",
        base_color=(0.25, 0.10, 0.035),
        metallic=0.05,
        roughness=0.34,
        clearcoat=0.65,
    )
    mats["hemi_orange"] = make_material(
        "Engine_HemiOrange",
        base_color=(0.72, 0.12, 0.02),
        metallic=0.32,
        roughness=0.38,
    )
    mats["cast_alu"] = make_material(
        "Engine_CastAluminum",
        base_color=(0.56, 0.59, 0.64),
        metallic=0.80,
        roughness=0.26,
    )
    mats["exhaust_steel"] = make_material(
        "Exhaust_HeatSteel",
        base_color=(0.54, 0.47, 0.40),
        metallic=0.90,
        roughness=0.30,
    )
    mats["brake_rotor"] = make_material(
        "Brake_RotorSteel",
        base_color=(0.30, 0.32, 0.36),
        metallic=0.85,
        roughness=0.40,
    )
    mats["caliper_red"] = make_material(
        "Brake_CaliperRed",
        base_color=(0.68, 0.04, 0.03),
        metallic=0.38,
        roughness=0.34,
    )
    mats["coil_blue"] = make_material(
        "Suspension_Spring",
        base_color=(0.15, 0.28, 0.48),
        metallic=0.45,
        roughness=0.34,
    )
    mats["headlight_lamp"] = make_material(
        "Lamp_Headlight",
        base_color=(0.82, 0.85, 0.90),
        metallic=0.10,
        roughness=0.16,
        emission=(0.88, 0.90, 0.94),
        emission_strength=0.65,
    )
    mats["taillight_lamp"] = make_material(
        "Lamp_Taillight",
        base_color=(0.45, 0.012, 0.005),
        metallic=0.04,
        roughness=0.16,
        emission=(0.95, 0.035, 0.008),
        emission_strength=1.55,
    )
    mats["tail_matte_black"] = make_material(
        "TailPanel_MatteBlack",
        base_color=(0.018, 0.020, 0.026),
        metallic=0.12,
        roughness=0.62,
    )
    mats["tail_smoked_lens"] = make_material(
        "TailLens_DarkCore",
        base_color=(0.010, 0.012, 0.015),
        metallic=0.08,
        roughness=0.28,
        clearcoat=0.35,
        clearcoat_roughness=0.18,
    )
    mats["gloss_black"] = make_material(
        "Trim_GlossBlack",
        base_color=(0.018, 0.020, 0.026),
        metallic=0.22,
        roughness=0.14,
        clearcoat=0.85,
        clearcoat_roughness=0.08,
    )
    mats["plate_white"] = make_material(
        "Plate_White",
        base_color=(0.82, 0.84, 0.87),
        metallic=0.04,
        roughness=0.42,
    )
    mats["reverse_white"] = make_material(
        "Lamp_WhiteReverse",
        base_color=(0.18, 0.20, 0.24),
        metallic=0.28,
        roughness=0.22,
        clearcoat=0.65,
        emission=(0.25, 0.28, 0.34),
        emission_strength=0.12,
    )
    # Muted flush side markers (keep materials for hazard toggle without distracting bright spots)
    mats["amber_lamp"] = make_material(
        "Lamp_AmberMarker",
        base_color=(0.24, 0.08, 0.01),
        metallic=0.08,
        roughness=0.42,
        emission=(0.55, 0.18, 0.01),
        emission_strength=0.0,
    )
    mats["rear_marker"] = make_material(
        "Lamp_RearMarker",
        base_color=(0.24, 0.015, 0.012),
        metallic=0.08,
        roughness=0.40,
        emission=(0.55, 0.04, 0.01),
        emission_strength=0.0,
    )
    mats["rear_reflector"] = make_material(
        "RearReflector_Ruby",
        base_color=(0.48, 0.016, 0.012),
        metallic=0.22,
        roughness=0.22,
        clearcoat=0.75,
        clearcoat_roughness=0.10,
    )
    mats["wheel_dark_pocket"] = make_material(
        "Wheel_DarkPocket",
        base_color=(0.045, 0.050, 0.064),
        metallic=0.58,
        roughness=0.26,
    )
    mats["wheel_machined"] = make_material(
        "Wheel_MachinedLip",
        base_color=(0.74, 0.78, 0.84),
        metallic=0.92,
        roughness=0.14,
    )
    mats["wheel_spoke"] = make_material(
        "Wheel_ForgedSpoke",
        base_color=(0.44, 0.48, 0.54),
        metallic=0.86,
        roughness=0.20,
    )
    return mats


# ---------------------------------------------------------------------------
# Reference-Faithful Muscle Car Proportions (Low-Poly Widebody)
# Car faces -Y (nose = -2.44, tail = +2.44). +Z = Up. +X = Driver Left.
# ---------------------------------------------------------------------------
WHEEL_FRONT_Y = -1.42
WHEEL_REAR_Y = 1.38
WHEEL_RADIUS_F = 0.345
WHEEL_RADIUS_R = 0.352
WHEEL_TRACK_FRONT = 0.902
WHEEL_TRACK_REAR = 0.934
ARCH_RADIUS_F = 0.405
ARCH_RADIUS_R = 0.420

# Clean 7-segment symmetric low-poly wheel arch curve
ARCH_DEGS = (-12.0, 17.0, 46.0, 75.0, 105.0, 134.0, 163.0, 192.0)

# Twin racing stripe X boundaries (center crimson gap 13 cm, each stripe 24 cm wide)
STRIPE_IN = 0.065
STRIPE_OUT = 0.305
CENTER_DECK_X = [-0.67, -STRIPE_OUT, -STRIPE_IN, STRIPE_IN, STRIPE_OUT, 0.67]


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def nose_sweep_y(x):
    """Challenger V-nose sweep-back visible in top-down reference view."""
    nx = min(1.0, abs(x) / 0.92)
    return -2.44 + 0.088 * (nx * nx)


def tail_sweep_y(x):
    """Subtle convex rear tail wrap visible in top-down reference view."""
    nx = min(1.0, abs(x) / 0.92)
    return 2.44 - 0.048 * (nx * nx)


def body_profile_at_y(y):
    """Clean sculpted muscle car cross-section with crisp shoulder crease & coke-bottle pinch."""
    nose_taper = 1.0 - 0.068 * (1.0 - smoothstep(-2.44, -1.78, y))
    tail_taper = 1.0 - 0.036 * smoothstep(1.82, 2.44, y)

    front_flare = 0.072 * math.exp(-((y + 1.42) ** 2) / 0.30)
    rear_flare = 0.128 * math.exp(-((y - 1.38) ** 2) / 0.46)
    door_pinch = -0.036 * math.exp(-((y - 0.02) ** 2) / 0.30)

    hw_shoulder = (0.935 + front_flare + rear_flare + door_pinch) * nose_taper * tail_taper
    waist_tuck = -0.012 * math.exp(-((y - 0.02) ** 2) / 0.32)
    hw_mid = hw_shoulder + 0.016 * (1.0 - 0.45 * smoothstep(1.80, 2.44, y)) + waist_tuck
    hw_sill = hw_shoulder - 0.064 - 0.016 * smoothstep(1.85, 2.44, y)
    hw_crown = hw_shoulder - 0.132 + 0.042 * smoothstep(1.75, 2.44, y)

    if y < -1.84:
        z_sill = 0.215 + 0.085 * (1.0 - smoothstep(-2.44, -1.84, y))
    elif y > 1.80:
        z_sill = 0.215 + 0.065 * smoothstep(1.80, 2.44, y)
    else:
        z_sill = 0.215

    # Signature muscle-car rear quarter hip kick-up & sloped aggressive front hood/fender line
    rear_hip_lift = 0.088 * smoothstep(0.18, 1.35, y) - 0.030 * smoothstep(1.86, 2.44, y)
    nose_drop = -0.114 * (1.0 - smoothstep(-2.44, -1.25, y))

    z_belt = 0.840 + rear_hip_lift + nose_drop
    z_shoulder = z_belt - 0.056
    z_mid = 0.510 + 0.050 * smoothstep(0.25, 1.50, y) - 0.052 * (1.0 - smoothstep(-2.44, -1.55, y))
    z_crown_edge = z_belt + 0.032

    if y < -0.56:
        z_crown_center = z_crown_edge + 0.024 * smoothstep(-2.42, -0.80, y)
    else:
        z_crown_center = z_crown_edge + 0.016

    return {
        "hw_sill": hw_sill,
        "hw_mid": hw_mid,
        "hw_shoulder": hw_shoulder,
        "hw_crown": hw_crown,
        "z_sill": z_sill,
        "z_mid": z_mid,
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
        zz = max(0.215, z_center + r_arch * math.sin(ang))
        pts.append((yy, zz))
    return pts


def deck_z_at(x, y):
    p = body_profile_at_y(y)
    t = min(1.0, abs(x) / 0.67)
    z = p["z_crown_center"] * (1.0 - t * t * 0.25) + p["z_crown_edge"] * (t * t * 0.25)
    # Subtle flush Challenger power dome on main hood (NO protruding box scoop!)
    if -2.26 <= y <= -0.60 and abs(x) < 0.44:
        lat = 1.0 - smoothstep(0.28, 0.44, abs(x))
        lng = smoothstep(-2.26, -1.92, y) * (1.0 - 0.45 * smoothstep(-1.05, -0.58, y))
        z += 0.026 * lat * lng
    return z


def build_body_and_panels(mats, root):
    body_group = create_empty("BodyShell", (0, 0, 0), root)
    bm = bmesh.new()

    front_arch = arch_points(WHEEL_FRONT_Y, ARCH_RADIUS_F, WHEEL_RADIUS_F)
    rear_arch = arch_points(WHEEL_REAR_Y, ARCH_RADIUS_R, WHEEL_RADIUS_R)

    front_stations = [
        (-2.36, None),
        (-2.08, None),
        *[(yy, zz) for yy, zz in front_arch],
        (-0.80, None),
        (-0.552, None),
    ]
    rocker_stations = [-0.552, -0.18, 0.18, 0.552]
    rear_stations = [
        (0.552, None),
        (0.78, None),
        *[(yy, zz) for yy, zz in rear_arch],
        (1.94, None),
        (2.16, None),
        (2.40, None),
    ]

    # Nose corner & tail corner profile helpers
    p_n = body_profile_at_y(-2.36)
    p_tail = body_profile_at_y(2.40)

    def build_side_section(stations, sign, rocker_only=False):
        grid = []
        for idx, item in enumerate(stations):
            if rocker_only:
                y, arch_z = item, None
            else:
                y, arch_z = item
            p = body_profile_at_y(y)
            if rocker_only:
                pts = [
                    Vector((sign * (p["hw_sill"] - 0.14), y, 0.21)),
                    Vector((sign * p["hw_sill"], y, 0.215)),
                    Vector((sign * (p["hw_sill"] + 0.025), y, 0.295)),
                    Vector((sign * (p["hw_sill"] - 0.065), y, 0.308)),
                ]
            else:
                z_low = max(p["z_sill"], arch_z) if arch_z is not None else p["z_sill"]
                z_mid = min(p["z_shoulder"] - 0.06, max(z_low + 0.04, p["z_mid"]))
                if arch_z is not None:
                    hw_low = p["hw_mid"] - 0.012
                elif y > 1.80:
                    # Smooth transition behind rear wheel arch so lower outer quarter never pinches!
                    t_post = smoothstep(1.79, 2.40, y)
                    hw_low = (p["hw_mid"] - 0.012) * (1.0 - t_post) + p["hw_sill"] * t_post
                elif y < -1.84:
                    t_pre = smoothstep(-1.82, -2.36, y)
                    hw_low = (p["hw_mid"] - 0.012) * (1.0 - t_pre) + p["hw_sill"] * t_pre
                else:
                    hw_low = p["hw_sill"]
                inner_lip = hw_low - 0.085
                # Follow nose V-sweep at the very first front station so fender brow & nose header meet seamlessly
                is_nose_tip = (not rocker_only) and (y < -2.30)
                is_tail_tip = (not rocker_only) and (y > 2.35)
                y_sill = nose_sweep_y(hw_low) if is_nose_tip else (tail_sweep_y(hw_low) if is_tail_tip else y)
                y_mid = nose_sweep_y(p["hw_mid"]) if is_nose_tip else (tail_sweep_y(p["hw_mid"]) if is_tail_tip else y)
                y_sho = nose_sweep_y(p["hw_shoulder"]) if is_nose_tip else (tail_sweep_y(p["hw_shoulder"]) if is_tail_tip else y)
                y_crw = nose_sweep_y(p["hw_crown"]) if is_nose_tip else (tail_sweep_y(p["hw_crown"]) if is_tail_tip else y)
                y_dck = nose_sweep_y(0.67) if is_nose_tip else (tail_sweep_y(0.67) if is_tail_tip else y)
                z_dck = deck_z_at(0.67, y_dck)
                if is_tail_tip and y_dck > 2.30:
                    z_dck -= 0.015 * ((y_dck - 2.30) / 0.14)
                pts = [
                    Vector((sign * inner_lip, y_sill, z_low - 0.008)),
                    Vector((sign * hw_low, y_sill, z_low)),
                    Vector((sign * p["hw_mid"], y_mid, z_mid)),
                    Vector((sign * p["hw_shoulder"], y_sho, p["z_shoulder"])),
                    Vector((sign * p["hw_crown"], y_crw, p["z_crown_edge"])),
                    Vector((sign * 0.67, y_dck, z_dck)),
                ]
            grid.append([bm.verts.new(pt) for pt in pts])

        for i in range(len(grid) - 1):
            for j in range(len(grid[i]) - 1):
                v1, v2 = grid[i][j], grid[i][j + 1]
                v3, v4 = grid[i + 1][j + 1], grid[i + 1][j]
                bm.faces.new((v4, v3, v2, v1) if sign > 0 else (v1, v2, v3, v4))

    for sign in (1.0, -1.0):
        build_side_section(front_stations, sign, rocker_only=False)
        build_side_section(rocker_stations, sign, rocker_only=True)
        build_side_section(rear_stations, sign, rocker_only=False)

    # Center Deck Sections (Nose Header, Cowl, Rear Trunk Decklid) with Twin Stripes
    def build_center_deck(y_rows_fn):
        grid = []
        for y_row in y_rows_fn:
            vrow = []
            for x, y, z in y_row:
                vrow.append(bm.verts.new(Vector((x, y, z))))
            grid.append(vrow)
        for i in range(len(grid) - 1):
            for j in range(len(CENTER_DECK_X) - 1):
                f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
                f.material_index = 1 if j in (1, 3) else 0

    # Front nose header (follows V-nose sweep cleanly from swept edge back to hood seam y=-2.26)
    nose_header_rows = []
    for t_row in (0.0, 1.0):
        row = []
        for x in CENTER_DECK_X:
            y_front = nose_sweep_y(x)
            y = y_front * (1.0 - t_row) + (-2.26) * t_row
            z = deck_z_at(x, y)
            row.append((x, y, z))
        nose_header_rows.append(row)
    build_center_deck(nose_header_rows)

    # Sculpted overhanging nose brow wrapping seamlessly across full front width down to grille bezel
    brow_x = [
        -p_n["hw_shoulder"],
        -p_n["hw_crown"],
        -0.67,
        -STRIPE_OUT,
        -STRIPE_IN,
        STRIPE_IN,
        STRIPE_OUT,
        0.67,
        p_n["hw_crown"],
        p_n["hw_shoulder"],
    ]
    brow_rows = []
    for row_idx, (dy_fwd, dz_drop) in enumerate([(0.0, 0.0), (-0.015, -0.044), (0.032, -0.118)]):
        row = []
        for x in brow_x:
            y_base = nose_sweep_y(x)
            if abs(x) <= 0.67:
                z_base = deck_z_at(x, y_base)
            elif abs(x) <= p_n["hw_crown"] + 0.005:
                z_base = p_n["z_crown_edge"]
            else:
                z_base = p_n["z_shoulder"]

            if row_idx == 2 and abs(x) <= 0.785:
                zz = 0.662
            else:
                zz = z_base + dz_drop
            row.append(bm.verts.new(Vector((x, y_base + dy_fwd, zz))))
        brow_rows.append(row)

    for i in range(len(brow_rows) - 1):
        for j in range(len(brow_x) - 1):
            f = bm.faces.new((brow_rows[i][j], brow_rows[i + 1][j], brow_rows[i + 1][j + 1], brow_rows[i][j + 1]))
            f.material_index = 1 if j in (3, 5) else 0

    # Front fender cheeks wrapping seamlessly around grille ends down to bumper bar & splitter
    for sign in (1.0, -1.0):
        y_sh = nose_sweep_y(p_n["hw_shoulder"])
        y_md = nose_sweep_y(p_n["hw_mid"])
        y_sl = nose_sweep_y(p_n["hw_sill"])
        ch_up = [
            bm.verts.new(Vector((sign * p_n["hw_shoulder"], y_sh, p_n["z_shoulder"]))),
            bm.verts.new(Vector((sign * p_n["hw_mid"], y_md, p_n["z_mid"]))),
            bm.verts.new(Vector((sign * 0.785, nose_sweep_y(0.785) + 0.032, 0.468))),
            bm.verts.new(Vector((sign * 0.780, nose_sweep_y(0.780) + 0.032, 0.662))),
            bm.verts.new(Vector((sign * p_n["hw_shoulder"], y_sh + 0.032, p_n["z_shoulder"] - 0.118))),
        ]
        f_cu = bm.faces.new(list(reversed(ch_up)) if sign > 0 else ch_up)
        f_cu.material_index = 0

        ch_lo = [
            bm.verts.new(Vector((sign * p_n["hw_mid"], y_md, p_n["z_mid"]))),
            bm.verts.new(Vector((sign * p_n["hw_sill"], y_sl, p_n["z_sill"]))),
            bm.verts.new(Vector((sign * 0.855, nose_sweep_y(0.855) + 0.042, 0.252))),
            bm.verts.new(Vector((sign * 0.855, nose_sweep_y(0.855) + 0.032, 0.378))),
            bm.verts.new(Vector((sign * 0.785, nose_sweep_y(0.785) + 0.032, 0.468))),
        ]
        f_cl = bm.faces.new(ch_lo if sign > 0 else list(reversed(ch_lo)))
        f_cl.material_index = 0

    # Cowl & Rear Trunk Decklid (follows tail sweep seamlessly)
    cowl_rows = []
    for y in (-0.58, -0.44):
        cowl_rows.append([(x, y, deck_z_at(x, y)) for x in CENTER_DECK_X])
    build_center_deck(cowl_rows)

    trunk_rows = []
    for y_t in (1.56, 1.88, 2.18, 2.40):
        row = []
        for x in CENTER_DECK_X:
            y = y_t if y_t < 2.35 else tail_sweep_y(x)
            z = deck_z_at(x, y)
            if y > 2.30:
                z -= 0.015 * ((y - 2.30) / 0.14)
            row.append((x, y, z))
        trunk_rows.append(row)
    build_center_deck(trunk_rows)

    # Sculpted rear tail fascia: sleek wide planted muscle stance, wider beveled tail pocket,
    # muscular outward bumper shelf, recessed plate pocket, and painted lower bumper corner aprons
    tail_top_x = [
        -p_tail["hw_crown"], -0.760, -0.670, -0.520, -0.240, -0.194,
        0.0,
        0.194, 0.240, 0.520, 0.670, 0.760, p_tail["hw_crown"],
    ]
    tail_lip_x = [
        -0.896, -0.842, -0.822, -0.520, -0.240, -0.194,
        0.0,
        0.194, 0.240, 0.520, 0.822, 0.842, 0.896,
    ]
    tail_hi_x = [
        -0.912, -0.842, -0.822, -0.520, -0.240, -0.194,
        0.0,
        0.194, 0.240, 0.520, 0.822, 0.842, 0.912,
    ]
    tail_shelf_x = [
        -p_tail["hw_mid"], -0.842, -0.818, -0.520, -0.240, -0.194,
        0.0,
        0.194, 0.240, 0.520, 0.818, 0.842, p_tail["hw_mid"],
    ]
    x_pl_t_out = p_tail["hw_mid"] * 0.86 + p_tail["hw_sill"] * 0.14
    x_pl_b_out = p_tail["hw_mid"] * 0.66 + p_tail["hw_sill"] * 0.34
    x_mid_out = p_tail["hw_mid"] * 0.56 + p_tail["hw_sill"] * 0.44
    tail_pl_top_x = [
        -x_pl_t_out, -0.842, -0.818, -0.520, -0.240, -0.194,
        0.0,
        0.194, 0.240, 0.520, 0.818, 0.842, x_pl_t_out,
    ]
    tail_pl_bot_x = [
        -x_pl_b_out, -0.785, -0.665, -0.520, -0.240, -0.194,
        0.0,
        0.194, 0.240, 0.520, 0.665, 0.785, x_pl_b_out,
    ]
    tail_mid_x = [
        -x_mid_out, -0.785, -0.665, -0.520, -0.240, -0.194,
        0.0,
        0.194, 0.240, 0.520, 0.665, 0.785, x_mid_out,
    ]
    tail_bot_x = [
        -p_tail["hw_sill"], -0.745, -0.665, -0.520, -0.240, -0.194,
        0.0,
        0.194, 0.240, 0.520, 0.665, 0.745, p_tail["hw_sill"],
    ]

    def tail_top_z(x):
        ax = abs(x)
        if ax <= 0.67:
            y = tail_sweep_y(x)
            z = deck_z_at(x, y)
            if y > 2.30:
                z -= 0.015 * ((y - 2.30) / 0.14)
            return z
        u = smoothstep(0.67, p_tail["hw_crown"], ax)
        y67 = tail_sweep_y(0.67)
        z67 = deck_z_at(0.67, y67) - 0.015 * ((y67 - 2.30) / 0.14)
        return z67 * (1.0 - u) + p_tail["z_crown_edge"] * u

    def tail_shelf_y(x):
        return tail_sweep_y(x) + 0.018 * (1.0 - smoothstep(0.68, p_tail["hw_mid"], abs(x)))

    tail_v_top = [
        bm.verts.new(Vector((x, tail_sweep_y(x), tail_top_z(x))))
        for x in tail_top_x
    ]
    tail_v_lip = [
        bm.verts.new(Vector((x, tail_sweep_y(x) - (0.028 if abs(x) <= 0.824 else 0.0), 0.812)))
        for x in tail_lip_x
    ]
    tail_v_hi = [
        bm.verts.new(Vector((x, tail_sweep_y(x) - (0.028 if abs(x) <= 0.824 else 0.0), 0.634)))
        for x in tail_hi_x
    ]
    tail_v_shelf = [
        bm.verts.new(
            Vector((
                x,
                tail_shelf_y(x),
                p_tail["z_mid"] if abs(x) >= p_tail["hw_mid"] - 0.002 else 0.600,
            ))
        )
        for x in tail_shelf_x
    ]
    tail_v_pl_top = [
        bm.verts.new(
            Vector((
                x,
                tail_sweep_y(x) + 0.002 if abs(x) >= 0.88 else (tail_shelf_y(x) - (0.022 if abs(x) <= 0.195 else 0.003)),
                p_tail["z_mid"] * 0.68 + 0.438 * 0.32 if abs(x) >= 0.88 else 0.580,
            ))
        )
        for x in tail_pl_top_x
    ]
    tail_v_pl_bot = [
        bm.verts.new(
            Vector((
                x,
                tail_sweep_y(x) + 0.002 if abs(x) >= 0.88 else (tail_sweep_y(x) - (0.018 if abs(x) <= 0.195 else -0.006)),
                p_tail["z_mid"] * 0.22 + 0.438 * 0.78 if abs(x) >= 0.88 else 0.464,
            ))
        )
        for x in tail_pl_bot_x
    ]
    tail_v_mid = [
        bm.verts.new(
            Vector((
                x,
                tail_sweep_y(x) + (0.001 if abs(x) >= 0.87 else -0.008),
                0.438,
            ))
        )
        for x in tail_mid_x
    ]
    tail_v_bot = [
        bm.verts.new(Vector((x, tail_sweep_y(x) - 0.024, p_tail["z_sill"] - 0.024)))
        for x in tail_bot_x
    ]
    tail_v_bk_top = [
        bm.verts.new(Vector((x, tail_sweep_y(x) - 0.220, 0.438)))
        for x in tail_mid_x
    ]
    tail_v_bk_bot = [
        bm.verts.new(Vector((x, tail_sweep_y(x) - 0.220, 0.215)))
        for x in tail_mid_x
    ]

    n_tail = len(tail_top_x)
    for j in range(n_tail - 1):
        in_tail_pocket = 2 <= j <= n_tail - 4
        in_plate_pocket = 5 <= j <= 6
        # Upper crimson trunk lip across full width under ducktail spoiler
        f0 = bm.faces.new((tail_v_top[j], tail_v_top[j + 1], tail_v_lip[j + 1], tail_v_lip[j]))
        f0.material_index = 0
        # Recessed matte-black tail pocket (wider 82.2 cm cavity) + chamfered crimson outer cheeks
        f1 = bm.faces.new((tail_v_lip[j], tail_v_lip[j + 1], tail_v_hi[j + 1], tail_v_hi[j]))
        f1.material_index = 2 if in_tail_pocket else 0
        # Sculpted outward bumper shelf lip directly under taillights
        f2 = bm.faces.new((tail_v_hi[j], tail_v_hi[j + 1], tail_v_shelf[j + 1], tail_v_shelf[j]))
        f2.material_index = 0
        # Recessed trapezoidal license-plate pocket upper wall, face & lower wall
        f_pt = bm.faces.new((tail_v_shelf[j], tail_v_shelf[j + 1], tail_v_pl_top[j + 1], tail_v_pl_top[j]))
        f_pt.material_index = 0
        f_pf = bm.faces.new((tail_v_pl_top[j], tail_v_pl_top[j + 1], tail_v_pl_bot[j + 1], tail_v_pl_bot[j]))
        f_pf.material_index = 2 if in_plate_pocket else 0
        f_pb = bm.faces.new((tail_v_pl_bot[j], tail_v_pl_bot[j + 1], tail_v_mid[j + 1], tail_v_mid[j]))
        f_pb.material_index = 0
        # Outer painted rear bumper corner aprons OR recessed dark bulkhead well behind diffuser/quad tips
        if j <= 1 or j >= n_tail - 3:
            f3 = bm.faces.new((tail_v_mid[j], tail_v_mid[j + 1], tail_v_bot[j + 1], tail_v_bot[j]))
            f3.material_index = 0
        else:
            f3_ceil = bm.faces.new((tail_v_mid[j], tail_v_mid[j + 1], tail_v_bk_top[j + 1], tail_v_bk_top[j]))
            f3_ceil.material_index = 2
            f3_back = bm.faces.new((tail_v_bk_top[j], tail_v_bk_top[j + 1], tail_v_bk_bot[j + 1], tail_v_bk_bot[j]))
            f3_back.material_index = 2

    for sign in (1.0, -1.0):
        yc_cr = tail_sweep_y(p_tail["hw_crown"])
        yc_sh = tail_sweep_y(p_tail["hw_shoulder"])
        yc_sl = tail_sweep_y(p_tail["hw_sill"])
        outer_idx = 0 if sign < 0 else -1

        v_cr = tail_v_top[outer_idx]
        v_sh = bm.verts.new(Vector((sign * p_tail["hw_shoulder"], yc_sh, p_tail["z_shoulder"])))
        v_sl = bm.verts.new(Vector((sign * p_tail["hw_sill"], yc_sl, p_tail["z_sill"])))
        v_lip_out = tail_v_lip[outer_idx]
        v_hi_out = tail_v_hi[outer_idx]
        v_md = tail_v_shelf[outer_idx]
        v_pl_t = tail_v_pl_top[outer_idx]
        v_pl_b = tail_v_pl_bot[outer_idx]
        v_mid_out = tail_v_mid[outer_idx]
        v_bot_out = tail_v_bot[outer_idx]

        # Outward-wound convex faces sharing edges consistently with rear fascia quads
        f_tu1 = bm.faces.new((v_cr, v_lip_out, v_sh) if sign < 0 else (v_lip_out, v_cr, v_sh))
        f_tu1.material_index = 0
        f_tu2 = bm.faces.new((v_lip_out, v_hi_out, v_md, v_sh) if sign < 0 else (v_md, v_hi_out, v_lip_out, v_sh))
        f_tu2.material_index = 0
        f_tl1 = bm.faces.new((v_md, v_sl, v_mid_out, v_pl_b, v_pl_t) if sign < 0 else (v_mid_out, v_pl_b, v_pl_t, v_md, v_sl))
        f_tl1.material_index = 0
        f_tl2 = bm.faces.new((v_sl, v_bot_out, v_mid_out) if sign < 0 else (v_bot_out, v_mid_out, v_sl))
        f_tl2.material_index = 0

    # Door jamb flanges
    for sign in (1.0, -1.0):
        for jy, joff in [(-0.552, -0.008), (0.552, 0.008)]:
            pj = body_profile_at_y(jy)
            jf = [
                bm.verts.new(Vector((sign * (pj["hw_sill"] + 0.005), jy, 0.30))),
                bm.verts.new(Vector((sign * (pj["hw_shoulder"] - 0.006), jy, pj["z_shoulder"]))),
                bm.verts.new(Vector((sign * (pj["hw_shoulder"] - 0.085), jy + joff, pj["z_shoulder"] - 0.01))),
                bm.verts.new(Vector((sign * (pj["hw_sill"] - 0.075), jy + joff, 0.30))),
            ]
            f_j = bm.faces.new(jf if (sign * jy) > 0 else list(reversed(jf)))
            f_j.material_index = 2

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh(
        "CarBody_Main",
        bm,
        [mats["paint"], mats["stripe"], mats["trim_dark"]],
        parent=body_group,
        smooth_angle_deg=34,
    )

    # -----------------------------------------------------------------------
    # Articulated Low-Poly Doors (Door_FL_Pivot & Door_FR_Pivot)
    # -----------------------------------------------------------------------
    door_y = [-0.550, -0.18, 0.18, 0.550]
    for side_name, sign in [("Door_FL", 1.0), ("Door_FR", -1.0)]:
        hinge = Vector((sign * 0.875, -0.548, 0.54))
        door_pivot = create_empty(side_name + "_Pivot", hinge, body_group)

        dbm = bmesh.new()
        dgrid = []
        for y in door_y:
            p = body_profile_at_y(y)
            z_mid = min(p["z_shoulder"] - 0.06, max(0.34, p["z_mid"]))
            pts = [
                Vector((sign * (p["hw_sill"] + 0.025), y, 0.295)) - hinge,
                Vector((sign * p["hw_mid"], y, z_mid)) - hinge,
                Vector((sign * p["hw_shoulder"], y, p["z_shoulder"])) - hinge,
                Vector((sign * p["hw_crown"], y, p["z_crown_edge"])) - hinge,
                Vector((sign * (p["hw_shoulder"] - 0.085), y, p["z_shoulder"] - 0.01)) - hinge,
                Vector((sign * (p["hw_sill"] - 0.065), y, 0.306)) - hinge,
            ]
            dgrid.append([dbm.verts.new(pt) for pt in pts])

        for i in range(len(dgrid) - 1):
            for j in range(len(dgrid[i]) - 1):
                v1, v2 = dgrid[i][j], dgrid[i][j + 1]
                v3, v4 = dgrid[i + 1][j + 1], dgrid[i + 1][j]
                f = dbm.faces.new((v4, v3, v2, v1) if sign > 0 else (v1, v2, v3, v4))
                f.material_index = 1 if j >= 4 else 0

        for end_idx, flip in [(0, sign > 0), (-1, sign < 0)]:
            row = dgrid[end_idx]
            f = dbm.faces.new(row if flip else list(reversed(row)))
            f.material_index = 1

        bmesh.ops.recalc_face_normals(dbm, faces=dbm.faces)
        link_mesh(side_name + "_Panel", dbm, [mats["paint"], mats["interior"]], parent=door_pivot, smooth_angle_deg=34)

        # Sculpted flush body-colored door handle w/ tucked dark pocket
        hbm = bmesh.new()
        hp = body_profile_at_y(0.36)
        cup = bmesh.ops.create_cube(hbm, size=1.0)
        bmesh.ops.scale(hbm, vec=(0.008, 0.128, 0.026), verts=cup["verts"])
        bmesh.ops.translate(hbm, vec=(-sign * 0.004, 0.0, 0.0), verts=cup["verts"])
        for f in hbm.faces:
            f.material_index = 1
        grip = bmesh.ops.create_cube(hbm, size=1.0)
        bmesh.ops.scale(hbm, vec=(0.020, 0.118, 0.021), verts=grip["verts"])
        bmesh.ops.translate(hbm, vec=(sign * 0.005, 0.0, 0.0), verts=grip["verts"])
        for v in grip["verts"]:
            for f in hbm.faces:
                if v in f.verts:
                    f.material_index = 0
        hloc = Vector((sign * (hp["hw_shoulder"] + 0.004), 0.36, hp["z_shoulder"] - 0.052)) - hinge
        link_mesh(side_name + "_Handle", hbm, [mats["paint"], mats["trim_dark"]], parent=door_pivot, location=hloc)

        # Flat door glass (top front corner tucked cleanly behind A-pillar for top-view polish)
        gbm = bmesh.new()
        win_pts = [
            Vector((sign * 0.766, -0.49, 0.862)) - hinge,
            Vector((sign * 0.785, 0.36, 0.882)) - hinge,
            Vector((sign * 0.635, 0.36, 1.202)) - hinge,
            Vector((sign * 0.632, -0.055, 1.196)) - hinge,
        ]
        gv = [gbm.verts.new(pt) for pt in win_pts]
        gbm.faces.new(gv if sign > 0 else list(reversed(gv)))
        bmesh.ops.recalc_face_normals(gbm, faces=gbm.faces)
        link_mesh(side_name + "_Glass", gbm, mats["glass"], parent=door_pivot)

        # Sleek swept aerodynamic side mirror w/ dark inner mirror face on angled stalk
        mbm = bmesh.new()
        m_cap = bmesh.ops.create_cone(mbm, cap_ends=True, segments=10, radius1=0.044, radius2=0.022, depth=0.134)
        bmesh.ops.rotate(mbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=m_cap["verts"])
        bmesh.ops.scale(mbm, vec=(1.42, 1.0, 0.66), verts=m_cap["verts"])
        for f in mbm.faces:
            f.material_index = 0
        m_glass = bmesh.ops.create_cube(mbm, size=1.0)
        bmesh.ops.scale(mbm, vec=(0.096, 0.012, 0.044), verts=m_glass["verts"])
        bmesh.ops.translate(mbm, vec=(0.0, 0.062, 0.0), verts=m_glass["verts"])
        for v in m_glass["verts"]:
            for f in mbm.faces:
                if v in f.verts:
                    f.material_index = 1
        bmesh.ops.rotate(mbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -7.0), 3, "Z"), verts=mbm.verts)
        mloc = Vector((sign * 0.910, -0.35, 0.898)) - hinge
        link_mesh(side_name + "_Mirror", mbm, [mats["paint"], mats["trim_dark"]], parent=door_pivot, location=mloc, smooth_angle_deg=34)
        sbm = bmesh.new()
        bmesh.ops.create_cube(sbm, size=1.0)
        bmesh.ops.scale(sbm, vec=(0.022, 0.056, 0.052), verts=sbm.verts)
        bmesh.ops.rotate(sbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -26.0), 3, "Y"), verts=sbm.verts)
        sloc = Vector((sign * 0.862, -0.36, 0.876)) - hinge
        link_mesh(side_name + "_MirrorStem", sbm, mats["trim_dark"], parent=door_pivot, location=sloc)

    # -----------------------------------------------------------------------
    # Articulated Low-Poly Sleek Sculpted Hood + Twin Stripes (flush edges)
    # -----------------------------------------------------------------------
    hood_hinge = Vector((0.0, -0.575, 0.905))
    hood_pivot = create_empty("HoodPivot", hood_hinge, body_group)

    hood_x = [-0.670, -0.44, -STRIPE_OUT, -STRIPE_IN, STRIPE_IN, STRIPE_OUT, 0.44, 0.670]
    hood_y = [-2.26, -1.92, -1.48, -1.02, -0.575]
    hbm = bmesh.new()
    hgrid = []
    for y in hood_y:
        row = []
        for x in hood_x:
            z = deck_z_at(x, y)
            row.append(hbm.verts.new(Vector((x, y, z)) - hood_hinge))
        hgrid.append(row)

    for i in range(len(hgrid) - 1):
        for j in range(len(hood_x) - 1):
            f = hbm.faces.new((hgrid[i][j], hgrid[i][j + 1], hgrid[i + 1][j + 1], hgrid[i + 1][j]))
            f.material_index = 1 if j in (2, 4) else 0

    bmesh.ops.recalc_face_normals(hbm, faces=hbm.faces)
    hood_mesh = link_mesh("Hood_Panel", hbm, [mats["paint"], mats["stripe"]], parent=hood_pivot, smooth_angle_deg=34)
    sol = hood_mesh.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol.thickness = 0.012
    sol.offset = -1.0

    # Subtle cowl wiper bar
    cv_bm = bmesh.new()
    for cx in (-0.32, 0.32):
        res = bmesh.ops.create_cube(cv_bm, size=1.0)
        bmesh.ops.scale(cv_bm, vec=(0.44, 0.045, 0.010), verts=res["verts"])
        bmesh.ops.translate(cv_bm, vec=(cx, -0.51, 0.896), verts=res["verts"])
    link_mesh("Cowl_WiperVents", cv_bm, mats["trim_dark"], parent=body_group)

    # -----------------------------------------------------------------------
    # Sleek Fastback Roof, Watertight Wide Sail C-Pillars & Dark Tinted Glass
    # -----------------------------------------------------------------------
    rbm = bmesh.new()
    p092 = body_profile_at_y(0.92)
    p112 = body_profile_at_y(1.12)
    p156 = body_profile_at_y(1.56)

    # Roof & C-pillar stations where outer edge sweeps smoothly to fender crown (zero gap!)
    roof_rows_cfg = [
        # (y, glass_edge_x, mid_pillar_x, outer_hw, z_center, z_outer)
        (-0.05, 0.50, 0.56, 0.635, 1.246, 1.202),
        (0.32, 0.50, 0.56, 0.632, 1.262, 1.214),
        (0.68, 0.455, 0.56, 0.635, 1.244, 1.200),
        (0.92, 0.470, 0.63, 0.745, 1.168, 1.072),
        (1.12, 0.482, 0.68, p112["hw_crown"], 1.105, p112["z_crown_edge"]),
        (1.56, 0.505, 0.67, p156["hw_crown"], 0.946, p156["z_crown_edge"]),
    ]

    rgrid = []
    for i_s, (y, x_gl, x_mp, x_out, zc, zo) in enumerate(roof_rows_cfg):
        xs_row = [-x_out, -x_mp, -x_gl, -STRIPE_OUT, -STRIPE_IN, STRIPE_IN, STRIPE_OUT, x_gl, x_mp, x_out]
        row = []
        for j_x, x in enumerate(xs_row):
            y_adj = y
            if i_s == 0:
                y_adj = y - 0.025 * (1.0 - (x / x_out) ** 2)
            elif i_s == 2 and abs(x) <= x_gl + 0.02:
                y_adj = y + 0.020 * (1.0 - (x / x_gl) ** 2)

            if abs(x) <= x_gl + 0.002:
                u = abs(x) / x_gl
                z = zc - 0.016 * (u * u)
            else:
                u = (abs(x) - x_gl) / max(0.01, x_out - x_gl)
                z_gl = zc - 0.016
                z = z_gl * (1.0 - u) + zo * u
            # Snap y=1.56 inner trunk deck seam cleanly to deck_z_at
            if i_s == 5 and abs(x) <= 0.675:
                z = deck_z_at(x, 1.56)
            row.append(rbm.verts.new(Vector((x, y_adj, z))))
        rgrid.append(row)

    for i in range(len(rgrid) - 1):
        for j in range(len(rgrid[i]) - 1):
            # Rear fastback glass aperture spans rows 2..5 and columns 2..6 (between -x_gl and +x_gl)
            is_rear_glass = (i >= 2) and (2 <= j <= 6)
            if is_rear_glass:
                continue
            f = rbm.faces.new((rgrid[i][j], rgrid[i][j + 1], rgrid[i + 1][j + 1], rgrid[i + 1][j]))
            f.material_index = 1 if (i < 2 and j in (3, 5)) else 0

    # A-pillars connecting front roof corners down to cowl corners cleanly
    for sign in (1.0, -1.0):
        p_cowl = Vector((sign * 0.780, -0.528, 0.875))
        p_cowl_in = Vector((sign * 0.728, -0.525, 0.882))
        v_top_in = rgrid[0][1] if sign < 0 else rgrid[0][-2]
        v_top = rgrid[0][0] if sign < 0 else rgrid[0][-1]
        v_cowl = rbm.verts.new(p_cowl)
        v_cowl_in = rbm.verts.new(p_cowl_in)
        f = rbm.faces.new(
            (v_top, v_top_in, v_cowl_in, v_cowl) if sign > 0 else (v_cowl, v_cowl_in, v_top_in, v_top)
        )
        f.material_index = 0

        # Planar C-pillar sail triangle closing beltline behind rear quarter window without overlapping glass
        v_q_mid = rgrid[3][0] if sign < 0 else rgrid[3][-1]
        v_q_bot = rbm.verts.new(Vector((sign * p092["hw_crown"], 0.88, p092["z_crown_edge"])))
        v_112_out = rgrid[4][0] if sign < 0 else rgrid[4][-1]
        f_sail = rbm.faces.new(
            (v_112_out, v_q_bot, v_q_mid) if sign > 0 else (v_q_mid, v_q_bot, v_112_out)
        )
        f_sail.material_index = 0

    bmesh.ops.recalc_face_normals(rbm, faces=rbm.faces)
    roof_obj = link_mesh("Roof_And_Pillars", rbm, [mats["paint"], mats["stripe"]], parent=body_group, smooth_angle_deg=34)
    sol_r = roof_obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol_r.thickness = 0.016
    sol_r.offset = -1.0

    # Windshield + Flush Rear Fastback Glass + Kicked-Up Quarter Glass
    # (Includes intermediate y=0.92 row matching Roof_And_Pillars C-pillar slope & +6mm proud so zero Z-fighting!)
    wg_bm = bmesh.new()
    ws_bot = [
        wg_bm.verts.new(Vector((-0.728, -0.525, 0.886))),
        wg_bm.verts.new(Vector((0.0, -0.545, 0.896))),
        wg_bm.verts.new(Vector((0.728, -0.525, 0.886))),
    ]
    ws_top = [
        wg_bm.verts.new(Vector((-0.56, -0.050, 1.228))),
        wg_bm.verts.new(Vector((0.0, -0.075, 1.246))),
        wg_bm.verts.new(Vector((0.56, -0.050, 1.228))),
    ]
    wg_bm.faces.new((ws_bot[0], ws_bot[1], ws_top[1], ws_top[0]))
    wg_bm.faces.new((ws_bot[1], ws_bot[2], ws_top[2], ws_top[1]))

    # Rear fastback glass seamlessly matching Roof_And_Pillars inner glass opening (with y=0.92 station!)
    rg_rows = [
        [
            wg_bm.verts.new(Vector((-0.453, 0.684, 1.234))),
            wg_bm.verts.new(Vector((0.0, 0.704, 1.250))),
            wg_bm.verts.new(Vector((0.453, 0.684, 1.234))),
        ],
        [
            wg_bm.verts.new(Vector((-0.468, 0.924, 1.159))),
            wg_bm.verts.new(Vector((0.0, 0.924, 1.174))),
            wg_bm.verts.new(Vector((0.468, 0.924, 1.159))),
        ],
        [
            wg_bm.verts.new(Vector((-0.480, 1.124, 1.096))),
            wg_bm.verts.new(Vector((0.0, 1.124, 1.111))),
            wg_bm.verts.new(Vector((0.480, 1.124, 1.096))),
        ],
        [
            wg_bm.verts.new(Vector((-0.503, 1.564, deck_z_at(0.503, 1.56) + 0.005))),
            wg_bm.verts.new(Vector((0.0, 1.564, deck_z_at(0.0, 1.56) + 0.005))),
            wg_bm.verts.new(Vector((0.503, 1.564, deck_z_at(0.503, 1.56) + 0.005))),
        ],
    ]
    for r in range(len(rg_rows) - 1):
        for j in range(2):
            wg_bm.faces.new((rg_rows[r][j], rg_rows[r][j + 1], rg_rows[r + 1][j + 1], rg_rows[r + 1][j]))

    # Rear quarter glass tucked flush into C-pillar edge (no protruding gap!)
    for sign in (1.0, -1.0):
        qg = [
            wg_bm.verts.new(Vector((sign * 0.785, 0.40, 0.882))),
            wg_bm.verts.new(Vector((sign * p092["hw_crown"], 0.88, p092["z_crown_edge"]))),
            wg_bm.verts.new(Vector((sign * 0.745, 0.92, 1.072))),
            wg_bm.verts.new(Vector((sign * 0.635, 0.68, 1.200))),
            wg_bm.verts.new(Vector((sign * 0.635, 0.40, 1.202))),
        ]
        wg_bm.faces.new(qg if sign > 0 else list(reversed(qg)))

    bmesh.ops.recalc_face_normals(wg_bm, faces=wg_bm.faces)
    link_mesh("Windshield_And_Glass", wg_bm, mats["glass"], parent=body_group, smooth_angle_deg=34)

    # Dark Satin Window Surround Trim
    def add_trim_tube(name, points, radius=0.011, mat=mats["trim_dark"]):
        tbm = bmesh.new()
        segs = 4
        for idx in range(len(points) - 1):
            p0 = Vector(points[idx])
            p1 = Vector(points[idx + 1])
            seg = p1 - p0
            if seg.length < 1e-5:
                continue
            quat = seg.normalized().to_track_quat("Z", "Y")
            r0 = [
                tbm.verts.new(
                    p0
                    + (
                        quat
                        @ Vector(
                            (
                                radius * math.cos(2 * math.pi * k / segs),
                                radius * math.sin(2 * math.pi * k / segs),
                                0,
                            )
                        )
                    )
                )
                for k in range(segs)
            ]
            r1 = [
                tbm.verts.new(
                    p1
                    + (
                        quat
                        @ Vector(
                            (
                                radius * math.cos(2 * math.pi * k / segs),
                                radius * math.sin(2 * math.pi * k / segs),
                                0,
                            )
                        )
                    )
                )
                for k in range(segs)
            ]
            for k in range(segs):
                kn = (k + 1) % segs
                tbm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
        bmesh.ops.recalc_face_normals(tbm, faces=tbm.faces)
        return link_mesh(name, tbm, mat, parent=body_group)

    add_trim_tube(
        "Trim_Windshield",
        [
            (-0.728, -0.525, 0.882),
            (-0.56, -0.050, 1.224),
            (0.0, -0.075, 1.242),
            (0.56, -0.050, 1.224),
            (0.728, -0.525, 0.882),
            (0.0, -0.545, 0.892),
            (-0.728, -0.525, 0.882),
        ],
        radius=0.009,
        mat=mats["trim_dark"],
    )

    for s_name, sign in [("L", 1.0), ("R", -1.0)]:
        add_trim_tube(
            f"Trim_DripRail_{s_name}",
            [
                (sign * 0.766, -0.50, 0.874),
                (sign * 0.634, -0.05, 1.200),
                (sign * 0.634, 0.40, 1.204),
                (sign * 0.634, 0.68, 1.200),
                (sign * 0.740, 0.915, 1.070),
                (sign * 0.832, 0.88, p092["z_crown_edge"]),
                (sign * 0.786, 0.38, 0.882),
                (sign * 0.766, -0.50, 0.874),
            ],
            radius=0.007,
            mat=mats["trim_dark"],
        )
        # Flush Gloss-Black B-Pillar bridging cleanly between door glass and quarter glass
        bp_bm = bmesh.new()
        bp_pts = [
            (sign * 0.786, 0.355, 0.880),
            (sign * 0.786, 0.408, 0.880),
            (sign * 0.635, 0.408, 1.202),
            (sign * 0.635, 0.355, 1.202),
        ]
        bp_in = [
            (sign * 0.774, 0.355, 0.880),
            (sign * 0.774, 0.408, 0.880),
            (sign * 0.623, 0.408, 1.202),
            (sign * 0.623, 0.355, 1.202),
        ]
        vo = [bp_bm.verts.new(Vector(p)) for p in bp_pts]
        vi = [bp_bm.verts.new(Vector(p)) for p in bp_in]
        bp_bm.faces.new(vo if sign > 0 else list(reversed(vo)))
        bp_bm.faces.new(list(reversed(vi)) if sign > 0 else vi)
        for k in range(4):
            kn = (k + 1) % 4
            bp_bm.faces.new((vo[k], vi[k], vi[kn], vo[kn]) if sign > 0 else (vo[kn], vi[kn], vi[k], vo[k]))
        bmesh.ops.recalc_face_normals(bp_bm, faces=bp_bm.faces)
        link_mesh(f"Trim_BPillar_{s_name}", bp_bm, mats["gloss_black"], parent=body_group)

    # Sleek Wide Sculpted Challenger Ducktail Spoiler w/ Flush Rear-Facing Center Brake Slit
    sp_bm = bmesh.new()
    sp_xs = [
        -0.855, -0.770, -0.640, -0.480, -STRIPE_OUT, -0.175, -STRIPE_IN,
        0.0,
        STRIPE_IN, 0.175, STRIPE_OUT, 0.480, 0.640, 0.770, 0.855,
    ]
    sp_rings = []
    for x in sp_xs:
        ax = abs(x)
        u = ax / 0.855
        wing_taper = 1.0 - 0.44 * smoothstep(0.70, 1.0, u)
        center_notch = 1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.18, ax))
        y_base = tail_sweep_y(x)
        z_lead = 0.928 - 0.014 * u * u
        z_rear = (deck_z_at(min(0.67, ax), y_base) - 0.015 * ((y_base - 2.30) / 0.14) if ax <= 0.67 else 0.914 - 0.014 * u * u)
        kick = 0.072 * wing_taper * center_notch
        y_rear_ext = y_base + 0.058 - 0.044 * smoothstep(0.70, 1.0, u) - 0.005 * (1.0 - smoothstep(0.0, 0.16, ax))
        y_lead = 2.185 + 0.072 * smoothstep(0.70, 1.0, u)
        prof = [
            (y_lead, z_lead - 0.005),
            (y_lead + 0.068, z_lead + 0.008 * wing_taper),
            (y_rear_ext - 0.048, z_rear + kick * 0.66),
            (y_rear_ext - 0.012, z_rear + kick),
            (y_rear_ext, z_rear + kick - 0.014),
            (y_base + 0.006, z_rear - 0.008),
            (y_base - 0.014, z_rear - 0.009),
        ]
        sp_rings.append([sp_bm.verts.new(Vector((x, py, pz))) for py, pz in prof])

    p_count = 7
    for i in range(len(sp_rings) - 1):
        r0 = sp_rings[i]
        r1 = sp_rings[i + 1]
        for j in range(p_count):
            jn = (j + 1) % p_count
            f = sp_bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            f.material_index = 0
    r_left = sp_rings[0]
    r_right = sp_rings[-1]
    for j in range(1, p_count - 1):
        f_l = sp_bm.faces.new((r_left[0], r_left[j + 1], r_left[j]))
        f_l.material_index = 0
        f_r = sp_bm.faces.new((r_right[0], r_right[j], r_right[j + 1]))
        f_r.material_index = 0

    bmesh.ops.recalc_face_normals(sp_bm, faces=sp_bm.faces)
    link_mesh("RearSpoiler_Ducktail", sp_bm, [mats["stripe"]], parent=body_group, smooth_angle_deg=34)

    # Flush Horizontal Center High-Mount Third Brake LED Slit seated cleanly on spoiler rear face
    tb_bm = bmesh.new()
    tb_xs = [-0.115, -0.058, 0.0, 0.058, 0.115]
    tb_rings = []
    for x in tb_xs:
        ax = abs(x)
        center_notch = 1.0 - 0.12 * (1.0 - smoothstep(0.0, 0.18, ax))
        y_base = tail_sweep_y(x)
        z_rear = deck_z_at(ax, y_base) - 0.015 * ((y_base - 2.30) / 0.14)
        kick = 0.072 * center_notch
        y_rear_ext = y_base + 0.058 - 0.005 * (1.0 - smoothstep(0.0, 0.16, ax))
        # Midpoint along rear-facing underside bevel: between (y_rear_ext, z_rear+kick-0.014) and (y_base+0.006, z_rear-0.008)
        t_face = 0.56
        yc = y_rear_ext * t_face + (y_base + 0.006) * (1.0 - t_face) + 0.004
        zc = (z_rear + kick - 0.014) * t_face + (z_rear - 0.008) * (1.0 - t_face)
        prof_tb = [
            (yc - 0.008, zc - 0.0042),
            (yc + 0.004, zc - 0.0042),
            (yc + 0.004, zc + 0.0042),
            (yc - 0.008, zc + 0.0042),
        ]
        tb_rings.append([tb_bm.verts.new(Vector((x, py, pz))) for py, pz in prof_tb])
    for i in range(len(tb_rings) - 1):
        for j in range(4):
            jn = (j + 1) % 4
            tb_bm.faces.new((tb_rings[i][j], tb_rings[i + 1][j], tb_rings[i + 1][jn], tb_rings[i][jn]))
    tb_bm.faces.new(list(reversed(tb_rings[0])))
    tb_bm.faces.new(tb_rings[-1])
    bmesh.ops.recalc_face_normals(tb_bm, faces=tb_bm.faces)
    link_mesh("RearSpoiler_ThirdBrake", tb_bm, mats["taillight_lamp"], parent=body_group)

    # -----------------------------------------------------------------------
    # Swept Sharknose Upper Grille, Recessed Quad 12-Sided Headlights,
    # Painted Bumper Bar w/ Stripes, Lower Intake & Chin Splitter
    # -----------------------------------------------------------------------
    gr_bm = bmesh.new()
    # Solid closed recessed dark backing slab behind twin headlight bays & center grille
    gb_xs = [-0.785, -0.38, 0.0, 0.38, 0.785]
    for j in range(len(gb_xs) - 1):
        x0, x1 = gb_xs[j], gb_xs[j + 1]
        yf0, yf1 = nose_sweep_y(x0) + 0.056, nose_sweep_y(x1) + 0.056
        yb0, yb1 = yf0 + 0.020, yf1 + 0.020
        f0 = gr_bm.verts.new(Vector((x0, yf0, 0.468)))
        f1 = gr_bm.verts.new(Vector((x1, yf1, 0.468)))
        f2 = gr_bm.verts.new(Vector((x1, yf1, 0.662)))
        f3 = gr_bm.verts.new(Vector((x0, yf0, 0.662)))
        b0 = gr_bm.verts.new(Vector((x0, yb0, 0.468)))
        b1 = gr_bm.verts.new(Vector((x1, yb1, 0.468)))
        b2 = gr_bm.verts.new(Vector((x1, yb1, 0.662)))
        b3 = gr_bm.verts.new(Vector((x0, yb0, 0.662)))
        gr_bm.faces.new((f0, f1, f2, f3))
        gr_bm.faces.new((b0, b3, b2, b1))
        gr_bm.faces.new((f3, f2, b2, b3))
        gr_bm.faces.new((b0, b1, f1, f0))
        if j == 0:
            gr_bm.faces.new((b0, f0, f3, b3))
        if j == len(gb_xs) - 2:
            gr_bm.faces.new((f1, b1, b2, f2))
    bmesh.ops.recalc_face_normals(gr_bm, faces=gr_bm.faces)
    link_mesh("FrontGrille_Backing", gr_bm, mats["trim_dark"], parent=body_group)

    # Swept 3D split-grille horizontal slats following nose_sweep_y(x) + mesh pocket dividers
    sl_bm = bmesh.new()
    slat_xs = [-0.365, -0.18, 0.0, 0.18, 0.365]
    for sz in (0.492, 0.526, 0.562, 0.598, 0.634):
        s_grid = []
        s_prof = [(0.052, -0.0045), (0.032, -0.0025), (0.032, 0.0045), (0.052, 0.0035)]
        for sx in slat_xs:
            sy = nose_sweep_y(sx)
            s_grid.append([sl_bm.verts.new(Vector((sx, sy + dy, sz + dz))) for dy, dz in s_prof])
        for i in range(len(s_grid) - 1):
            for j in range(4):
                jn = (j + 1) % 4
                sl_bm.faces.new((s_grid[i][j], s_grid[i][jn], s_grid[i + 1][jn], s_grid[i + 1][j]))
    for vx, vw in [(-0.372, 0.022), (-0.185, 0.010), (0.0, 0.024), (0.185, 0.010), (0.372, 0.022)]:
        res = bmesh.ops.create_cube(sl_bm, size=1.0)
        bmesh.ops.scale(sl_bm, vec=(vw, 0.032, 0.184), verts=res["verts"])
        bmesh.ops.translate(sl_bm, vec=(vx, nose_sweep_y(vx) + 0.044, 0.564), verts=res["verts"])
    bmesh.ops.recalc_face_normals(sl_bm, faces=sl_bm.faces)
    link_mesh("FrontGrille_Slats", sl_bm, mats["chassis"], parent=body_group)

    # Dark anodized grille perimeter surround + brushed-aluminum split-grille trim & R/T badge
    add_trim_tube(
        "Trim_GrilleBezel",
        [
            (-0.785, nose_sweep_y(0.785) + 0.032, 0.468),
            (0.0, nose_sweep_y(0.0) + 0.032, 0.468),
            (0.785, nose_sweep_y(0.785) + 0.032, 0.468),
            (0.780, nose_sweep_y(0.780) + 0.032, 0.662),
            (0.0, nose_sweep_y(0.0) + 0.032, 0.662),
            (-0.780, nose_sweep_y(0.780) + 0.032, 0.662),
            (-0.785, nose_sweep_y(0.785) + 0.032, 0.468),
        ],
        radius=0.013,
        mat=mats["trim_dark"],
    )

    badge_bm = bmesh.new()
    for vx in (-0.372, 0.372):
        res = bmesh.ops.create_cube(badge_bm, size=1.0)
        bmesh.ops.scale(badge_bm, vec=(0.006, 0.014, 0.168), verts=res["verts"])
        bmesh.ops.translate(badge_bm, vec=(vx, nose_sweep_y(vx) + 0.030, 0.564), verts=res["verts"])
    c_bar = bmesh.ops.create_cube(badge_bm, size=1.0)
    bmesh.ops.scale(c_bar, vec=(0.105, 0.014, 0.014), verts=c_bar["verts"])
    bmesh.ops.translate(c_bar, vec=(0.0, nose_sweep_y(0.0) + 0.028, 0.564), verts=c_bar["verts"])
    for f in badge_bm.faces:
        f.material_index = 0
    rt_badge = bmesh.ops.create_cube(badge_bm, size=1.0)
    bmesh.ops.scale(rt_badge, vec=(0.048, 0.014, 0.014), verts=rt_badge["verts"])
    bmesh.ops.translate(rt_badge, vec=(0.245, nose_sweep_y(0.245) + 0.028, 0.564), verts=rt_badge["verts"])
    for v in rt_badge["verts"]:
        for f in badge_bm.faces:
            if v in f.verts:
                f.material_index = 1
    bmesh.ops.recalc_face_normals(badge_bm, faces=badge_bm.faces)
    link_mesh("FrontGrille_Badge", badge_bm, [mats["chrome"], mats["caliper_red"]], parent=body_group)

    # Quad Angel-Eye LED Halo Headlights (24-seg smooth rings, chrome reflector bowls & L-hook DRL blades)
    hl_lamp_bm = bmesh.new()
    hl_bezel_bm = bmesh.new()

    def add_oriented_halo_ring(bm_target, cx, cy, cz, yaw_tilt, r_out, r_in, depth, segs=24, mat_idx=0):
        vy_f = -depth * 0.5
        vy_b = depth * 0.5
        vo_f, vo_b, vi_f, vi_b = [], [], [], []
        ct, st = math.cos(yaw_tilt), math.sin(yaw_tilt)
        for k in range(segs):
            a = 2.0 * math.pi * k / segs
            px = math.cos(a)
            pz = math.sin(a)
            for rx, ry_l, rz, lst in [
                (r_out * px, vy_f, r_out * pz, vo_f),
                (r_out * px, vy_b, r_out * pz, vo_b),
                (r_in * px, vy_f, r_in * pz, vi_f),
                (r_in * px, vy_b, r_in * pz, vi_b),
            ]:
                wx = cx + rx * ct - ry_l * st
                wy = cy + rx * st + ry_l * ct
                wz = cz + rz
                lst.append(bm_target.verts.new(Vector((wx, wy, wz))))
        for k in range(segs):
            kn = (k + 1) % segs
            faces = [
                bm_target.faces.new((vo_f[k], vo_f[kn], vi_f[kn], vi_f[k])),
                bm_target.faces.new((vo_b[k], vi_b[k], vi_b[kn], vo_b[kn])),
                bm_target.faces.new((vo_f[k], vo_b[k], vo_b[kn], vo_f[kn])),
                bm_target.faces.new((vi_f[k], vi_f[kn], vi_b[kn], vi_b[k])),
            ]
            for face in faces:
                face.material_index = mat_idx

    pod_specs = [
        (-0.652, 0.068, 0.058, 0.047, 0.036, 0.025),
        (-0.490, 0.062, 0.052, 0.041, 0.033, 0.022),
        (0.490, 0.062, 0.052, 0.041, 0.033, 0.022),
        (0.652, 0.068, 0.058, 0.047, 0.036, 0.025),
    ]
    for hx, r_cup, r_ho, r_hi, r_sh, r_pr in pod_specs:
        hy = nose_sweep_y(hx) + 0.040
        hz = 0.568
        yaw_tilt = -math.atan(2.0 * 0.088 * hx / (0.92 * 0.92))

        # 1. Dark recessed outer barrel housing cup + smoked backing disc (mat_idx = 0)
        add_oriented_halo_ring(hl_bezel_bm, hx, hy + 0.005, hz, yaw_tilt, r_cup, r_ho + 0.001, 0.036, segs=24, mat_idx=0)
        bowl = bmesh.ops.create_cone(
            hl_bezel_bm, cap_ends=True, segments=24, radius1=r_ho + 0.004, radius2=r_ho, depth=0.012
        )
        bmesh.ops.rotate(hl_bezel_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=bowl["verts"])
        bmesh.ops.rotate(hl_bezel_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(yaw_tilt, 3, "Z"), verts=bowl["verts"])
        bmesh.ops.translate(hl_bezel_bm, vec=(hx, hy + 0.019, hz), verts=bowl["verts"])

        # 2. Stepped polished chrome reflector cone bowl inside halo (mat_idx = 2)
        add_oriented_halo_ring(hl_bezel_bm, hx, hy + 0.011, hz, yaw_tilt, r_hi + 0.001, r_sh - 0.001, 0.012, segs=24, mat_idx=2)

        # 3. Machined aluminum projector shroud collar around center lens (mat_idx = 1)
        add_oriented_halo_ring(hl_bezel_bm, hx, hy + 0.005, hz, yaw_tilt, r_sh, r_pr + 0.001, 0.016, segs=24, mat_idx=1)

        # 4. Sculpted dark-matte aggressive angry-eyelid upper brow cap (mat_idx = 0)
        brow_cap = bmesh.ops.create_cube(hl_bezel_bm, size=1.0)
        bmesh.ops.scale(hl_bezel_bm, vec=(r_cup * 1.95, 0.026, 0.016), verts=brow_cap["verts"])
        bmesh.ops.rotate(hl_bezel_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-6.0 if hx > 0 else 6.0), 3, "Y"), verts=brow_cap["verts"])
        bmesh.ops.rotate(hl_bezel_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(yaw_tilt, 3, "Z"), verts=brow_cap["verts"])
        bmesh.ops.translate(hl_bezel_bm, vec=(hx, hy - 0.004, hz + r_cup * 0.90), verts=brow_cap["verts"])

        # 5. Crisp 24-segment glowing Angel-Eye LED Halo Ring (HeadlightLamps)
        add_oriented_halo_ring(hl_lamp_bm, hx, hy - 0.003, hz, yaw_tilt, r_ho, r_hi, 0.014, segs=24, mat_idx=0)

        # 6. Convex faceted LED projector jewel lens dome inside the shroud collar
        proj = bmesh.ops.create_cone(
            hl_lamp_bm, cap_ends=True, segments=18, radius1=r_pr, radius2=r_pr * 0.72, depth=0.016
        )
        bmesh.ops.rotate(hl_lamp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=proj["verts"])
        bmesh.ops.rotate(hl_lamp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(yaw_tilt, 3, "Z"), verts=proj["verts"])
        bmesh.ops.translate(hl_lamp_bm, vec=(hx, hy + 0.001, hz), verts=proj["verts"])

    # Continuous wrap-around L-hook LED DRL light-blade under each twin-halo housing
    for sign in (1.0, -1.0):
        drl_pts = [
            Vector((sign * 0.422, nose_sweep_y(0.422) + 0.034, 0.486)),
            Vector((sign * 0.568, nose_sweep_y(0.568) + 0.034, 0.486)),
            Vector((sign * 0.720, nose_sweep_y(0.720) + 0.034, 0.488)),
            Vector((sign * 0.742, nose_sweep_y(0.742) + 0.034, 0.514)),
        ]
        if sign < 0:
            drl_pts = list(reversed(drl_pts))
        vf_b, vf_t, vb_b, vb_t = [], [], [], []
        for p in drl_pts:
            vf_b.append(hl_lamp_bm.verts.new(p + Vector((0, 0, -0.0042))))
            vf_t.append(hl_lamp_bm.verts.new(p + Vector((0, 0, 0.0042))))
            vb_b.append(hl_lamp_bm.verts.new(p + Vector((0, 0.012, -0.0042))))
            vb_t.append(hl_lamp_bm.verts.new(p + Vector((0, 0.012, 0.0042))))
        for i in range(len(drl_pts) - 1):
            hl_lamp_bm.faces.new((vf_b[i], vf_b[i + 1], vf_t[i + 1], vf_t[i]))
            hl_lamp_bm.faces.new((vf_t[i], vf_t[i + 1], vb_t[i + 1], vb_t[i]))
            hl_lamp_bm.faces.new((vb_b[i], vb_b[i + 1], vf_b[i + 1], vf_b[i]))
            hl_lamp_bm.faces.new((vb_t[i], vb_t[i + 1], vb_b[i + 1], vb_b[i]))
        hl_lamp_bm.faces.new((vf_b[0], vf_t[0], vb_t[0], vb_b[0]))
        hl_lamp_bm.faces.new((vf_t[-1], vf_b[-1], vb_b[-1], vb_t[-1]))

    bmesh.ops.recalc_face_normals(hl_bezel_bm, faces=hl_bezel_bm.faces)
    bmesh.ops.recalc_face_normals(hl_lamp_bm, faces=hl_lamp_bm.faces)
    link_mesh(
        "Headlight_Bezels",
        hl_bezel_bm,
        [mats["trim_dark"], mats["cast_alu"], mats["chrome"]],
        parent=body_group,
        smooth_angle_deg=42,
    )
    link_mesh("HeadlightLamps", hl_lamp_bm, mats["headlight_lamp"], parent=body_group, smooth_angle_deg=42)

    # Painted Front Bumper Bar + Twin Center Stripes (z = 0.378..0.468)
    bm_b = bmesh.new()
    xs_fb = [-0.875, -0.67, -STRIPE_OUT, -STRIPE_IN, STRIPE_IN, STRIPE_OUT, 0.67, 0.875]
    pts_prof = [
        (0.065, -0.044),
        (0.014, -0.044),
        (-0.006, 0.000),
        (0.014, 0.044),
        (0.065, 0.044),
    ]
    bgrid = []
    for x in xs_fb:
        yc = nose_sweep_y(x) + 0.005
        row = [bm_b.verts.new(Vector((x, yc + dy, 0.422 + dz))) for dy, dz in pts_prof]
        bgrid.append(row)
    for i in range(len(bgrid) - 1):
        for j in range(len(pts_prof)):
            jn = (j + 1) % len(pts_prof)
            f = bm_b.faces.new((bgrid[i][j], bgrid[i][jn], bgrid[i + 1][jn], bgrid[i + 1][j]))
            f.material_index = 1 if i in (2, 4) else 0
    f_l = bm_b.faces.new(list(reversed(bgrid[0])))
    f_l.material_index = 0
    f_r = bm_b.faces.new(bgrid[-1])
    f_r.material_index = 0
    bmesh.ops.recalc_face_normals(bm_b, faces=bm_b.faces)
    link_mesh("FrontBumper_Fascia", bm_b, [mats["paint"], mats["stripe"]], parent=body_group, smooth_angle_deg=34)

    # Clean Wide Trapezoidal Lower Air Intake + Brake-Cooling Corner Ducts + Sculpted Chin Splitter w/ Winglets
    sp_lip_bm = bmesh.new()
    for sign in (1.0, -1.0):
        v_t_in = sp_lip_bm.verts.new(Vector((sign * 0.54, nose_sweep_y(0.54) + 0.032, 0.378)))
        v_t_out = sp_lip_bm.verts.new(Vector((sign * 0.855, nose_sweep_y(0.855) + 0.032, 0.378)))
        v_b_out = sp_lip_bm.verts.new(Vector((sign * 0.855, nose_sweep_y(0.855) + 0.042, 0.252)))
        v_b_in = sp_lip_bm.verts.new(Vector((sign * 0.62, nose_sweep_y(0.62) + 0.042, 0.252)))
        f_lv = sp_lip_bm.faces.new((v_t_in, v_b_in, v_b_out, v_t_out) if sign > 0 else (v_t_out, v_b_out, v_b_in, v_t_in))
        f_lv.material_index = 1

        d_in_t = sp_lip_bm.verts.new(Vector((sign * 0.60, nose_sweep_y(0.60) + 0.038, 0.354)))
        d_out_t = sp_lip_bm.verts.new(Vector((sign * 0.79, nose_sweep_y(0.79) + 0.038, 0.354)))
        d_out_b = sp_lip_bm.verts.new(Vector((sign * 0.80, nose_sweep_y(0.80) + 0.044, 0.270)))
        d_in_b = sp_lip_bm.verts.new(Vector((sign * 0.64, nose_sweep_y(0.64) + 0.044, 0.270)))
        f_duct = sp_lip_bm.faces.new((d_in_t, d_in_b, d_out_b, d_out_t) if sign > 0 else (d_out_t, d_out_b, d_in_b, d_in_t))
        f_duct.material_index = 0

    v_il_t = sp_lip_bm.verts.new(Vector((-0.54, nose_sweep_y(0.54) + 0.062, 0.380)))
    v_ir_t = sp_lip_bm.verts.new(Vector((0.54, nose_sweep_y(0.54) + 0.062, 0.380)))
    v_ir_b = sp_lip_bm.verts.new(Vector((0.62, nose_sweep_y(0.62) + 0.068, 0.248)))
    v_il_b = sp_lip_bm.verts.new(Vector((-0.62, nose_sweep_y(0.62) + 0.068, 0.248)))
    f_in = sp_lip_bm.faces.new((v_il_t, v_il_b, v_ir_b, v_ir_t))
    f_in.material_index = 0
    for lz in (0.290, 0.335):
        sl_l = sp_lip_bm.verts.new(Vector((-0.57, nose_sweep_y(0.57) + 0.042, lz)))
        sl_r = sp_lip_bm.verts.new(Vector((0.57, nose_sweep_y(0.57) + 0.042, lz)))
        sl_r2 = sp_lip_bm.verts.new(Vector((0.57, nose_sweep_y(0.57) + 0.060, lz - 0.010)))
        sl_l2 = sp_lip_bm.verts.new(Vector((-0.57, nose_sweep_y(0.57) + 0.060, lz - 0.010)))
        f_slat = sp_lip_bm.faces.new((sl_l, sl_l2, sl_r2, sl_r))
        f_slat.material_index = 0

    # Sleek satin-black chin splitter wrapping cleanly around the front lower lip + corner winglets
    spl_xs = [-0.905, -0.70, -0.36, 0.0, 0.36, 0.70, 0.905]
    spl_prof = [(0.095, 0.214), (-0.036, 0.216), (-0.042, 0.244), (0.095, 0.252)]
    spl_grid = []
    for x in spl_xs:
        yc = nose_sweep_y(x) + 0.008
        spl_grid.append([sp_lip_bm.verts.new(Vector((x, yc + dy, dz))) for dy, dz in spl_prof])
    for i in range(len(spl_grid) - 1):
        for j in range(len(spl_prof)):
            jn = (j + 1) % len(spl_prof)
            f_sp = sp_lip_bm.faces.new((spl_grid[i][j], spl_grid[i][jn], spl_grid[i + 1][jn], spl_grid[i + 1][j]))
            f_sp.material_index = 0
    f_sl = sp_lip_bm.faces.new(list(reversed(spl_grid[0])))
    f_sl.material_index = 0
    f_sr = sp_lip_bm.faces.new(spl_grid[-1])
    f_sr.material_index = 0
    for sign in (1.0, -1.0):
        wg = bmesh.ops.create_cube(sp_lip_bm, size=1.0)
        bmesh.ops.scale(sp_lip_bm, vec=(0.018, 0.125, 0.068), verts=wg["verts"])
        bmesh.ops.translate(sp_lip_bm, vec=(sign * 0.902, nose_sweep_y(0.902) + 0.034, 0.260), verts=wg["verts"])

    bmesh.ops.recalc_face_normals(sp_lip_bm, faces=sp_lip_bm.faces)
    link_mesh("FrontSplitter_Lip", sp_lip_bm, [mats["trim_dark"], mats["paint"]], parent=body_group, smooth_angle_deg=34)

    # -----------------------------------------------------------------------
    # Cohesive Trapezoidal Multi-Fin Rear Diffuser + Quad Slash-Cut Chrome Exhausts
    # -----------------------------------------------------------------------
    diff_bm = bmesh.new()

    def build_diff_strip(xs_strip, prof):
        dgrid = []
        for idx_dx, x in enumerate(xs_strip):
            yc = tail_sweep_y(x) - 0.010
            row = []
            for dy, dz in prof:
                row.append(diff_bm.verts.new(Vector((x, yc + dy, dz))))
            dgrid.append(row)
        for i in range(len(dgrid) - 1):
            for j in range(len(prof)):
                jn = (j + 1) % len(prof)
                diff_bm.faces.new((dgrid[i][j], dgrid[i][jn], dgrid[i + 1][jn], dgrid[i + 1][j]))
        diff_bm.faces.new(list(reversed(dgrid[0])))
        diff_bm.faces.new(dgrid[-1])

    # 1. Clean Trapezoidal Upper Diffuser Valance Brow framed inside crimson bumper corners (|x| <= 0.665)
    brow_xs = [-0.668, -0.620, -0.368, 0.0, 0.368, 0.620, 0.668]
    brow_prof = [(-0.20, 0.362), (0.002, 0.362), (0.014, 0.396), (0.002, 0.440), (-0.20, 0.440)]
    build_diff_strip(brow_xs, brow_prof)

    # 2. Upswept Center Aero Diffuser Tunnel (|x| <= 0.368, sloped cleanly upward toward rear)
    center_xs = [-0.368, -0.184, 0.0, 0.184, 0.368]
    center_prof = [(-0.22, 0.214), (0.002, 0.254), (0.012, 0.362), (-0.22, 0.362)]
    build_diff_strip(center_xs, center_prof)

    # 3. Clean Vertical Outer Diffuser Side Walls framing quad tips inside painted bumper aprons
    for spat_xs in ([-0.668, -0.635], [0.635, 0.668]):
        spat_prof = [(-0.18, 0.240), (-0.004, 0.248), (0.006, 0.362), (-0.18, 0.362)]
        build_diff_strip(spat_xs, spat_prof)

    # 4. Recessed Matte-Black Pocket Backing behind quad exhaust tips
    for pkt_xs in ([-0.635, -0.368], [0.368, 0.635]):
        pkt_prof = [(-0.22, 0.238), (-0.172, 0.238), (-0.172, 0.364), (-0.22, 0.364)]
        build_diff_strip(pkt_xs, pkt_prof)

    # 5. Six Bold Raked Vertical Aero Diffuser Strake Fins (flush and crisp inside center tunnel)
    for fx in (-0.352, -0.215, -0.078, 0.078, 0.215, 0.352):
        yc = tail_sweep_y(fx) - 0.008
        f_pts = [
            (fx - 0.010, yc - 0.195, 0.218),
            (fx + 0.010, yc - 0.195, 0.218),
            (fx + 0.010, yc + 0.014, 0.242),
            (fx - 0.010, yc + 0.014, 0.242),
            (fx - 0.010, yc - 0.195, 0.362),
            (fx + 0.010, yc - 0.195, 0.362),
            (fx + 0.010, yc + 0.006, 0.362),
            (fx - 0.010, yc + 0.006, 0.362),
        ]
        fv = [diff_bm.verts.new(Vector(p)) for p in f_pts]
        for q in (
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ):
            diff_bm.faces.new([fv[idx] for idx in q])

    bmesh.ops.recalc_face_normals(diff_bm, faces=diff_bm.faces)
    link_mesh("RearDiffuser_MatteBlack", diff_bm, mats["tail_matte_black"], parent=body_group, smooth_angle_deg=34)

    # Quad Staggered Slash-Cut Rolled-Edge Chrome Exhaust Tips + Deep Dark Soot Bores
    rtip_bm = bmesh.new()
    rbore_bm = bmesh.new()
    segs_tip = 16
    r_outer = 0.044
    r_bevel = 0.041
    r_inner = 0.034
    quad_specs = [
        (-0.562, -0.002),
        (-0.458, 0.012),
        (0.458, 0.012),
        (0.562, -0.002),
    ]
    for cx, y_stag in quad_specs:
        yc_tip = tail_sweep_y(cx) + 0.016 + y_stag
        cz = 0.296
        y_back = yc_tip - 0.185

        def tip_ring(radius, y_base, slash=0.0):
            verts = []
            for k in range(segs_tip):
                a = 2.0 * math.pi * k / segs_tip
                px = radius * math.cos(a)
                pz = radius * math.sin(a)
                y_cut = y_base + slash * (pz / max(1e-5, radius))
                verts.append(rtip_bm.verts.new(Vector((cx + px, y_cut, cz + pz))))
            return verts

        r_ob = tip_ring(r_outer, y_back, 0.0)
        r_of = tip_ring(r_outer, yc_tip - 0.006, 0.012)
        r_bf = tip_ring(r_bevel, yc_tip, 0.012)
        r_if = tip_ring(r_inner, yc_tip - 0.004, 0.011)
        r_ib = tip_ring(r_inner, y_back + 0.02, 0.0)

        for k in range(segs_tip):
            kn = (k + 1) % segs_tip
            rtip_bm.faces.new((r_ob[k], r_of[k], r_of[kn], r_ob[kn]))
            rtip_bm.faces.new((r_of[k], r_bf[k], r_bf[kn], r_of[kn]))
            rtip_bm.faces.new((r_bf[k], r_if[k], r_if[kn], r_bf[kn]))
            rtip_bm.faces.new((r_if[k], r_ib[k], r_ib[kn], r_if[kn]))

        bore = bmesh.ops.create_cone(
            rbore_bm, cap_ends=True, segments=12, radius1=r_inner * 0.96, radius2=r_inner * 0.96, depth=0.14
        )
        bmesh.ops.rotate(rbore_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=bore["verts"])
        bmesh.ops.translate(rbore_bm, vec=(cx, yc_tip - 0.088, cz), verts=bore["verts"])

    bmesh.ops.recalc_face_normals(rtip_bm, faces=rtip_bm.faces)
    link_mesh("Exhaust_RearDualTips", rtip_bm, mats["chrome"], parent=body_group, smooth_angle_deg=44)
    link_mesh("Exhaust_RearDualBores", rbore_bm, mats["tail_matte_black"], parent=body_group)

    # -----------------------------------------------------------------------
    # Wide Corner-to-Corner Challenger Split-Racetrack LED Taillight Fascia,
    # Smoked Polycarbonate Lenses, Subtle Crystal Reverse Strips, R/T Emblem & Show Plate
    # -----------------------------------------------------------------------
    tail_pivot = create_empty("TailPanel_Root", (0.0, 2.415, 0.723), body_group)
    tail_pivot.rotation_euler = Euler((math.radians(2.4), 0.0, 0.0), "XYZ")

    def tail_dy(x):
        return tail_sweep_y(x) - 2.415

    def add_curved_slab(bm_target, xs, y0_off, y1_off, z0, z1, bevel_z=0.0):
        grid_f = []
        grid_b = []
        for idx_s, x in enumerate(xs):
            ym = tail_dy(x)
            zb0, zb1 = z0, z1
            if bevel_z > 0.0 and (idx_s == 0 or idx_s == len(xs) - 1):
                zb0 += bevel_z
                zb1 -= bevel_z
            f_bot = bm_target.verts.new(Vector((x, ym + y1_off, zb0)))
            f_top = bm_target.verts.new(Vector((x, ym + y1_off, zb1)))
            b_bot = bm_target.verts.new(Vector((x, ym + y0_off, zb0)))
            b_top = bm_target.verts.new(Vector((x, ym + y0_off, zb1)))
            grid_f.append((f_bot, f_top))
            grid_b.append((b_bot, b_top))
        for i in range(len(xs) - 1):
            fb0, ft0 = grid_f[i]
            fb1, ft1 = grid_f[i + 1]
            bb0, bt0 = grid_b[i]
            bb1, bt1 = grid_b[i + 1]
            bm_target.faces.new((fb0, fb1, ft1, ft0))
            bm_target.faces.new((bb1, bb0, bt0, bt1))
            bm_target.faces.new((ft0, ft1, bt1, bt0))
            bm_target.faces.new((bb0, bb1, fb1, fb0))
        bm_target.faces.new((grid_b[0][0], grid_b[0][1], grid_f[0][1], grid_f[0][0]))
        bm_target.faces.new((grid_f[-1][0], grid_f[-1][1], grid_b[-1][1], grid_b[-1][0]))

    tp_bm = bmesh.new()
    full_xs = [-0.826, -0.56, -0.28, 0.0, 0.28, 0.56, 0.826]
    # Recessed matte-black heritage tail panel seated inside -0.028 pocket
    add_curved_slab(tp_bm, full_xs, -0.026, -0.012, -0.088, 0.088)
    # Sculpted matte-black perimeter surround frame
    add_curved_slab(tp_bm, full_xs, -0.014, 0.002, 0.068, 0.088)
    add_curved_slab(tp_bm, full_xs, -0.014, 0.002, -0.088, -0.068)
    add_curved_slab(tp_bm, [-0.826, -0.800], -0.014, 0.003, -0.088, 0.088)
    add_curved_slab(tp_bm, [0.800, 0.826], -0.014, 0.003, -0.088, 0.088)
    # Sleek center bridge & slim split pod dividers
    add_curved_slab(tp_bm, [-0.114, 0.0, 0.114], -0.014, 0.003, -0.084, 0.084)
    for sign in (1.0, -1.0):
        div_xs = sorted([sign * 0.448, sign * 0.478])
        add_curved_slab(tp_bm, div_xs, -0.014, 0.003, -0.072, 0.072)
    bmesh.ops.recalc_face_normals(tp_bm, faces=tp_bm.faces)
    link_mesh("TailPanel_MatteBlack", tp_bm, mats["tail_matte_black"], parent=tail_pivot, smooth_angle_deg=32)

    # Continuous Gloss-Black Aggressive Upper Eyelid Brow across full tail fascia
    tbz_bm = bmesh.new()
    add_curved_slab(tbz_bm, [-0.812, -0.54, 0.0, 0.54, 0.812], -0.002, 0.011, 0.062, 0.076)
    bmesh.ops.recalc_face_normals(tbz_bm, faces=tbz_bm.faces)
    link_mesh("Taillight_Bezels", tbz_bm, mats["gloss_black"], parent=tail_pivot, smooth_angle_deg=32)

    sc_bm = bmesh.new()
    # Curved glossy smoked polycarbonate lens beds for all 4 wide pods
    for bay_xs in (
        [-0.800, -0.639, -0.478],
        [-0.448, -0.281, -0.114],
        [0.114, 0.281, 0.448],
        [0.478, 0.639, 0.800],
    ):
        add_curved_slab(sc_bm, bay_xs, -0.012, -0.002, -0.068, 0.068)
    bmesh.ops.recalc_face_normals(sc_bm, faces=sc_bm.faces)
    link_mesh("TailLens_DarkCore", sc_bm, mats["tail_smoked_lens"], parent=tail_pivot, smooth_angle_deg=32)

    def build_rounded_rect_pts(hw, hh, r, corner_segs=3):
        r = min(r, hw * 0.45, hh * 0.45)
        pts = []
        corners = [
            (-hw + r, -hh + r, math.pi, 1.5 * math.pi),
            (hw - r, -hh + r, 1.5 * math.pi, 2.0 * math.pi),
            (hw - r, hh - r, 0.0, 0.5 * math.pi),
            (-hw + r, hh - r, 0.5 * math.pi, math.pi),
        ]
        for acx, acz, a0, a1 in corners:
            for s in range(corner_segs + 1):
                a = a0 + (a1 - a0) * (s / corner_segs)
                pts.append((acx + r * math.cos(a), acz + r * math.sin(a)))
        return pts

    def add_curved_racetrack_ring(bm_target, cx, width, height, bar_t, y_back_off, y_front_off, radius=0.024):
        hw = width * 0.5
        hh = height * 0.5
        outer_pts = build_rounded_rect_pts(hw, hh, radius, corner_segs=3)
        inner_pts = build_rounded_rect_pts(hw - bar_t, hh - bar_t, max(0.006, radius - bar_t * 0.8), corner_segs=3)

        vo_f = [bm_target.verts.new(Vector((cx + px, tail_dy(cx + px) + y_front_off, pz))) for px, pz in outer_pts]
        vo_b = [bm_target.verts.new(Vector((cx + px, tail_dy(cx + px) + y_back_off, pz))) for px, pz in outer_pts]
        vi_f = [bm_target.verts.new(Vector((cx + px, tail_dy(cx + px) + y_front_off, pz))) for px, pz in inner_pts]
        vi_b = [bm_target.verts.new(Vector((cx + px, tail_dy(cx + px) + y_back_off, pz))) for px, pz in inner_pts]

        n = len(outer_pts)
        for k in range(n):
            kn = (k + 1) % n
            bm_target.faces.new((vo_b[k], vo_f[k], vo_f[kn], vo_b[kn]))
            bm_target.faces.new((vo_f[k], vi_f[k], vi_f[kn], vo_f[kn]))
            bm_target.faces.new((vi_f[k], vi_b[k], vi_b[kn], vi_f[kn]))

    tl_bm = bmesh.new()
    # Wide, low-slung, razor-sharp split racetrack LED halos stretching corner-to-corner
    for pod_cx, pod_w in [(-0.640, 0.304), (-0.282, 0.304), (0.282, 0.304), (0.640, 0.304)]:
        add_curved_racetrack_ring(tl_bm, pod_cx, pod_w, 0.092, 0.013, -0.003, 0.008, radius=0.024)
    bmesh.ops.recalc_face_normals(tl_bm, faces=tl_bm.faces)
    link_mesh("TaillightLamps", tl_bm, mats["taillight_lamp"], parent=tail_pivot, smooth_angle_deg=38)

    # Subtle Slim Smoked-Crystal Reverse Light Slits inside inner bays
    rev_bm = bmesh.new()
    for rev_xs in ([-0.360, -0.204], [0.204, 0.360]):
        add_curved_slab(rev_bm, rev_xs, -0.004, 0.003, -0.020, -0.010)
    bmesh.ops.recalc_face_normals(rev_bm, faces=rev_bm.faces)
    link_mesh("TaillightReverseStrip", rev_bm, mats["reverse_white"], parent=tail_pivot)

    # Crisp Heritage Brushed-Chrome Bar + Red R/T Emblem mounted directly on matte-black center bridge
    rbadge_bm = bmesh.new()
    c_bar = bmesh.ops.create_cube(rbadge_bm, size=1.0)
    bmesh.ops.scale(rbadge_bm, vec=(0.098, 0.010, 0.014), verts=c_bar["verts"])
    bmesh.ops.translate(rbadge_bm, vec=(-0.024, tail_dy(-0.024) + 0.005, 0.002), verts=c_bar["verts"])
    for f in rbadge_bm.faces:
        f.material_index = 0
    rt_slash = bmesh.ops.create_cube(rbadge_bm, size=1.0)
    bmesh.ops.scale(rbadge_bm, vec=(0.044, 0.010, 0.014), verts=rt_slash["verts"])
    bmesh.ops.translate(rbadge_bm, vec=(0.056, tail_dy(0.056) + 0.005, 0.002), verts=rt_slash["verts"])
    for v in rt_slash["verts"]:
        for f in rbadge_bm.faces:
            if v in f.verts:
                f.material_index = 1
    bmesh.ops.recalc_face_normals(rbadge_bm, faces=rbadge_bm.faces)
    link_mesh("RearTail_Badge", rbadge_bm, [mats["chrome"], mats["caliper_red"]], parent=tail_pivot)

    # Sleek Custom Show Plate Fitted Flush Inside Recessed ±0.194 Pocket (0.360 x 0.126)
    pl_bm = bmesh.new()
    y_pl = tail_sweep_y(0.0) - 0.011
    z_pl = 0.520
    # Outer metallic chrome perimeter frame
    pl_chrome = bmesh.ops.create_cube(pl_bm, size=1.0)
    bmesh.ops.scale(pl_bm, vec=(0.360, 0.010, 0.126), verts=pl_chrome["verts"])
    for f in pl_bm.faces:
        f.material_index = 0
    # Inner sleek gloss-black show plate face
    pl_dark = bmesh.ops.create_cube(pl_bm, size=1.0)
    bmesh.ops.scale(pl_bm, vec=(0.338, 0.010, 0.108), verts=pl_dark["verts"])
    bmesh.ops.translate(pl_bm, vec=(0.0, 0.003, 0.0), verts=pl_dark["verts"])
    for v in pl_dark["verts"]:
        for f in pl_bm.faces:
            if v in f.verts:
                f.material_index = 1
    # Crisp sporty red top header bar + brushed silver stylized center plate bar
    pl_red = bmesh.ops.create_cube(pl_bm, size=1.0)
    bmesh.ops.scale(pl_bm, vec=(0.268, 0.008, 0.011), verts=pl_red["verts"])
    bmesh.ops.translate(pl_bm, vec=(0.0, 0.006, 0.032), verts=pl_red["verts"])
    for v in pl_red["verts"]:
        for f in pl_bm.faces:
            if v in f.verts:
                f.material_index = 2
    pl_txt = bmesh.ops.create_cube(pl_bm, size=1.0)
    bmesh.ops.scale(pl_bm, vec=(0.205, 0.008, 0.018), verts=pl_txt["verts"])
    bmesh.ops.translate(pl_bm, vec=(0.0, 0.006, -0.006), verts=pl_txt["verts"])
    for v in pl_txt["verts"]:
        for f in pl_bm.faces:
            if v in f.verts:
                f.material_index = 0
    bmesh.ops.rotate(pl_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-4.5), 3, "X"), verts=pl_bm.verts)
    bmesh.ops.translate(pl_bm, vec=(0.0, y_pl, z_pl), verts=pl_bm.verts)
    bmesh.ops.recalc_face_normals(pl_bm, faces=pl_bm.faces)
    link_mesh("Rear_LicensePlate", pl_bm, [mats["chrome"], mats["gloss_black"], mats["caliper_red"]], parent=body_group)

    # Crisp Flush Rear Bumper Reflector Blades on Outer Bumper Corners (z = 0.492)
    refl_bm = bmesh.new()
    for sign in (1.0, -1.0):
        r_xs = sorted([sign * 0.595, sign * 0.755])
        grid_rf = []
        for rx in r_xs:
            ry = tail_sweep_y(rx) + 0.006 * (1.0 - smoothstep(0.68, p_tail["hw_mid"], abs(rx)))
            grid_rf.append([
                refl_bm.verts.new(Vector((rx, ry + 0.008, 0.484))),
                refl_bm.verts.new(Vector((rx, ry + 0.008, 0.498))),
                refl_bm.verts.new(Vector((rx, ry - 0.004, 0.498))),
                refl_bm.verts.new(Vector((rx, ry - 0.004, 0.484))),
            ])
        for k in range(4):
            kn = (k + 1) % 4
            refl_bm.faces.new((grid_rf[0][k], grid_rf[1][k], grid_rf[1][kn], grid_rf[0][kn]))
        refl_bm.faces.new(list(reversed(grid_rf[0])))
        refl_bm.faces.new(grid_rf[1])
    bmesh.ops.recalc_face_normals(refl_bm, faces=refl_bm.faces)
    link_mesh("RearBumper_Reflectors", refl_bm, mats["rear_reflector"], parent=body_group)

    # Crisp, Flush, Visible Front & Rear Side Marker LED Blades
    mk_bm = bmesh.new()
    for sign in (1.0, -1.0):
        res = bmesh.ops.create_cube(mk_bm, size=1.0)
        bmesh.ops.scale(mk_bm, vec=(0.010, 0.105, 0.018), verts=res["verts"])
        p_mk = body_profile_at_y(-2.02)
        bmesh.ops.rotate(mk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -5.0), 3, "Z"), verts=res["verts"])
        bmesh.ops.translate(mk_bm, vec=(sign * (p_mk["hw_mid"] - 0.002), -2.02, 0.486), verts=res["verts"])
    bmesh.ops.recalc_face_normals(mk_bm, faces=mk_bm.faces)
    link_mesh("MarkerLamps", mk_bm, mats["amber_lamp"], parent=body_group)

    rmk_bm = bmesh.new()
    for sign in (1.0, -1.0):
        res = bmesh.ops.create_cube(rmk_bm, size=1.0)
        bmesh.ops.scale(rmk_bm, vec=(0.010, 0.105, 0.018), verts=res["verts"])
        p_rm = body_profile_at_y(2.12)
        bmesh.ops.rotate(rmk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * 3.5), 3, "Z"), verts=res["verts"])
        bmesh.ops.translate(rmk_bm, vec=(sign * (p_rm["hw_mid"] - 0.002), 2.12, 0.562), verts=res["verts"])
    bmesh.ops.recalc_face_normals(rmk_bm, faces=rmk_bm.faces)
    link_mesh("RearSideMarkers", rmk_bm, mats["rear_marker"], parent=body_group)

    # Signature Challenger Side Details: Side Marker Bezels, Fender R/T Badges & Driver-Side Billet Fuel Cap
    sd_bm = bmesh.new()
    for sign in (1.0, -1.0):
        # Matte-black perimeter bezels around front & rear side markers
        p_mk = body_profile_at_y(-2.02)
        fbz = bmesh.ops.create_cube(sd_bm, size=1.0)
        bmesh.ops.scale(fbz, vec=(0.008, 0.120, 0.028), verts=fbz["verts"])
        bmesh.ops.rotate(sd_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -5.0), 3, "Z"), verts=fbz["verts"])
        bmesh.ops.translate(sd_bm, vec=(sign * (p_mk["hw_mid"] - 0.004), -2.02, 0.486), verts=fbz["verts"])
        for v in fbz["verts"]:
            for f in sd_bm.faces:
                if v in f.verts:
                    f.material_index = 0

        p_rm = body_profile_at_y(2.12)
        rbz = bmesh.ops.create_cube(sd_bm, size=1.0)
        bmesh.ops.scale(rbz, vec=(0.008, 0.120, 0.028), verts=rbz["verts"])
        bmesh.ops.rotate(sd_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * 3.5), 3, "Z"), verts=rbz["verts"])
        bmesh.ops.translate(sd_bm, vec=(sign * (p_rm["hw_mid"] - 0.004), 2.12, 0.562), verts=rbz["verts"])
        for v in rbz["verts"]:
            for f in sd_bm.faces:
                if v in f.verts:
                    f.material_index = 0

        # Front Fender R/T Side Badges right behind the front wheel arch (y = -0.94, z = 0.675)
        p_bdg = body_profile_at_y(-0.94)
        xb_surf = p_bdg["hw_shoulder"] * 0.44 + p_bdg["hw_mid"] * 0.56
        b_chr = bmesh.ops.create_cube(sd_bm, size=1.0)
        bmesh.ops.scale(b_chr, vec=(0.008, 0.088, 0.014), verts=b_chr["verts"])
        bmesh.ops.translate(sd_bm, vec=(sign * (xb_surf + 0.001), -0.92, 0.676), verts=b_chr["verts"])
        for v in b_chr["verts"]:
            for f in sd_bm.faces:
                if v in f.verts:
                    f.material_index = 1
        b_red = bmesh.ops.create_cube(sd_bm, size=1.0)
        bmesh.ops.scale(b_red, vec=(0.008, 0.036, 0.014), verts=b_red["verts"])
        bmesh.ops.translate(sd_bm, vec=(sign * (xb_surf + 0.001), -0.992, 0.676), verts=b_red["verts"])
        for v in b_red["verts"]:
            for f in sd_bm.faces:
                if v in f.verts:
                    f.material_index = 2

    # Iconic Challenger Billet Fuel Filler Door on Driver (+X) Rear Quarter Haunch (y = 1.68)
    p_fc = body_profile_at_y(1.68)
    fc_x = p_fc["hw_shoulder"] * 0.72 + p_fc["hw_crown"] * 0.28
    fc_z = p_fc["z_shoulder"] + 0.018
    slope_ang = math.atan2(p_fc["hw_shoulder"] - p_fc["hw_crown"], p_fc["z_crown_edge"] - p_fc["z_shoulder"])
    fc_ring = bmesh.ops.create_cone(sd_bm, cap_ends=True, segments=12, radius1=0.062, radius2=0.058, depth=0.014)
    bmesh.ops.rotate(sd_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90) - slope_ang, 3, "Y"), verts=fc_ring["verts"])
    bmesh.ops.translate(sd_bm, vec=(fc_x - 0.001, 1.68, fc_z), verts=fc_ring["verts"])
    for v in fc_ring["verts"]:
        for f in sd_bm.faces:
            if v in f.verts:
                f.material_index = 0
    fc_cap = bmesh.ops.create_cone(sd_bm, cap_ends=True, segments=12, radius1=0.044, radius2=0.042, depth=0.016)
    bmesh.ops.rotate(sd_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90) - slope_ang, 3, "Y"), verts=fc_cap["verts"])
    bmesh.ops.translate(sd_bm, vec=(fc_x + 0.002, 1.68, fc_z + 0.002), verts=fc_cap["verts"])
    for v in fc_cap["verts"]:
        for f in sd_bm.faces:
            if v in f.verts:
                f.material_index = 1

    # Crisp Matte-Black Horizontal Window Beltline Weatherstrip Trim under Side Glass
    for sign in (1.0, -1.0):
        belt_pts = [
            (sign * 0.768, -0.50, 0.862),
            (sign * 0.786, 0.36, 0.880),
            (sign * 0.832, 0.88, p092["z_crown_edge"]),
        ]
        b_grid = []
        for bx, by, bz in belt_pts:
            b_grid.append([
                sd_bm.verts.new(Vector((bx - sign * 0.012, by, bz - 0.012))),
                sd_bm.verts.new(Vector((bx + sign * 0.006, by, bz - 0.012))),
                sd_bm.verts.new(Vector((bx + sign * 0.006, by, bz + 0.006))),
                sd_bm.verts.new(Vector((bx - sign * 0.012, by, bz + 0.006))),
            ])
        for i in range(len(b_grid) - 1):
            for k in range(4):
                kn = (k + 1) % 4
                f = sd_bm.faces.new((b_grid[i][k], b_grid[i][kn], b_grid[i + 1][kn], b_grid[i + 1][k]) if sign > 0 else (b_grid[i + 1][k], b_grid[i + 1][kn], b_grid[i][kn], b_grid[i][k]))
                f.material_index = 0

    bmesh.ops.recalc_face_normals(sd_bm, faces=sd_bm.faces)
    link_mesh("SideTrim_Details", sd_bm, [mats["trim_dark"], mats["chrome"], mats["caliper_red"]], parent=body_group)

    # Sealed Inner Wheel Well Arch Liners (hugging behind widebody flare lips so zero sky gaps show!)
    ww_bm = bmesh.new()
    for wy, zc, wr in [(WHEEL_FRONT_Y, WHEEL_RADIUS_F, ARCH_RADIUS_F - 0.012), (WHEEL_REAR_Y, WHEEL_RADIUS_R, ARCH_RADIUS_R - 0.012)]:
        for sign in (1.0, -1.0):
            x_out = sign * 0.945
            x_in = sign * 0.44
            v_out = []
            v_in = []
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
            ww_bm.faces.new(v_in if sign > 0 else list(reversed(v_in)))
    bmesh.ops.recalc_face_normals(ww_bm, faces=ww_bm.faces)
    link_mesh("WheelWells_Inner", ww_bm, mats["trim_dark"], parent=body_group)

    # Smooth Sculpted Widebody Wheel Arch Flares w/ Satin-Black Lip + Bold Aero Side Splitter Skirts
    wb_bm = bmesh.new()
    arch_flare_degs = [ -12.0 + (204.0 * k / 12.0) for k in range(13) ]
    arch_cfgs = [
        (WHEEL_FRONT_Y, WHEEL_RADIUS_F, ARCH_RADIUS_F, 0.958, 0.058),
        (WHEEL_REAR_Y, WHEEL_RADIUS_R, ARCH_RADIUS_R, 0.984, 0.076),
    ]
    for yc, zc, ra, base_hw, bulge in arch_cfgs:
        for sign in (1.0, -1.0):
            wgrid = []
            for deg in arch_flare_degs:
                ang = math.radians(deg)
                dy = -math.cos(ang)
                dz = math.sin(ang)
                crest_env = max(0.0, math.sin(ang)) ** 0.56
                tip_taper = -0.024 * (1.0 - smoothstep(0.0, 0.52, max(0.0, math.sin(ang))))
                b = bulge * crest_env + tip_taper
                lip_hw = base_hw + b
                prof = [
                    (lip_hw - 0.058, -0.008),
                    (lip_hw + 0.006, 0.000),
                    (lip_hw + 0.011, 0.018),
                    (base_hw + b * 0.42, 0.062),
                    (base_hw - 0.078, 0.112),
                ]
                row = []
                for x_off, r_off in prof:
                    rr = ra + r_off
                    yy = yc + rr * dy
                    zz = max(0.215, zc + rr * dz)
                    row.append(wb_bm.verts.new(Vector((sign * x_off, yy, zz))))
                wgrid.append(row)
            for i in range(len(wgrid) - 1):
                for j in range(len(wgrid[i]) - 1):
                    v1, v2 = wgrid[i][j], wgrid[i][j + 1]
                    v3, v4 = wgrid[i + 1][j + 1], wgrid[i + 1][j]
                    f = wb_bm.faces.new((v4, v3, v2, v1) if sign > 0 else (v1, v2, v3, v4))
                    f.material_index = 1 if j == 0 else 0

    # Two-Tone Side Rocker Skirts: Sculpted Crimson Upper Sill + Bold Matte-Black Side Splitter Blade
    for sign in (1.0, -1.0):
        # Upper painted rocker sill bridging cleanly between front & rear arch flares
        sgrid = []
        for yy in (-1.01, -0.55, 0.0, 0.55, 0.96):
            hw_blend = (
                0.946
                + 0.024 * math.exp(-((yy + 1.01) ** 2) / 0.05)
                + 0.048 * math.exp(-((yy - 0.96) ** 2) / 0.05)
            )
            pts = [
                (hw_blend - 0.075, 0.242),
                (hw_blend + 0.014, 0.246),
                (hw_blend + 0.006, 0.282),
                (hw_blend - 0.064, 0.304),
            ]
            sgrid.append([wb_bm.verts.new(Vector((sign * px, yy, pz))) for px, pz in pts])
        for i in range(len(sgrid) - 1):
            for j in range(len(sgrid[i]) - 1):
                v1, v2 = sgrid[i][j], sgrid[i][j + 1]
                v3, v4 = sgrid[i + 1][j + 1], sgrid[i + 1][j]
                f = wb_bm.faces.new((v4, v3, v2, v1) if sign > 0 else (v1, v2, v3, v4))
                f.material_index = 0

        # Bold lower matte-black side splitter aero blade w/ upswept rear winglet fin
        bgrid = []
        for yy in (-1.05, -0.55, 0.0, 0.55, 0.80, 0.99):
            hw_b = (
                0.952
                + 0.024 * math.exp(-((yy + 1.05) ** 2) / 0.05)
                + 0.046 * math.exp(-((yy - 0.99) ** 2) / 0.06)
            )
            wing_up = 0.056 * smoothstep(0.80, 0.99, yy)
            pts_b = [
                (hw_b - 0.095, 0.194),
                (hw_b + 0.042, 0.196),
                (hw_b + 0.046, 0.244 + wing_up),
                (hw_b - 0.065, 0.248),
            ]
            bgrid.append([wb_bm.verts.new(Vector((sign * px, yy, pz))) for px, pz in pts_b])
        for i in range(len(bgrid) - 1):
            for j in range(len(bgrid[i])):
                jn = (j + 1) % len(bgrid[i])
                v1, v2 = bgrid[i][j], bgrid[i][jn]
                v3, v4 = bgrid[i + 1][jn], bgrid[i + 1][j]
                f = wb_bm.faces.new((v4, v3, v2, v1) if sign > 0 else (v1, v2, v3, v4))
                f.material_index = 1
        wb_bm.faces.new(bgrid[0] if sign > 0 else list(reversed(bgrid[0]))).material_index = 1
        wb_bm.faces.new(list(reversed(bgrid[-1])) if sign > 0 else bgrid[-1]).material_index = 1

    bmesh.ops.recalc_face_normals(wb_bm, faces=wb_bm.faces)
    link_mesh("Widebody_Flares", wb_bm, [mats["paint"], mats["trim_dark"]], parent=body_group, smooth_angle_deg=34)

    return body_group, hood_pivot


# ---------------------------------------------------------------------------
# Low-Poly Interior Cabin + Steerable Steering Wheel
# ---------------------------------------------------------------------------
def build_interior(mats, root):
    int_group = create_empty("InteriorGroup", (0, 0, 0), root)

    s_bm = bmesh.new()
    for sx in (-0.36, 0.36):
        r1 = bmesh.ops.create_cube(s_bm, size=1.0)
        bmesh.ops.scale(s_bm, vec=(0.46, 0.48, 0.12), verts=r1["verts"])
        bmesh.ops.translate(s_bm, vec=(sx, 0.12, 0.34), verts=r1["verts"])
        r2 = bmesh.ops.create_cube(s_bm, size=1.0)
        bmesh.ops.scale(s_bm, vec=(0.44, 0.11, 0.54), verts=r2["verts"])
        bmesh.ops.rotate(s_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-16), 3, "X"), verts=r2["verts"])
        bmesh.ops.translate(s_bm, vec=(sx, 0.36, 0.61), verts=r2["verts"])
        r3 = bmesh.ops.create_cube(s_bm, size=1.0)
        bmesh.ops.scale(s_bm, vec=(0.22, 0.08, 0.13), verts=r3["verts"])
        bmesh.ops.translate(s_bm, vec=(sx, 0.43, 0.92), verts=r3["verts"])

    rb1 = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(1.24, 0.46, 0.14), verts=rb1["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, 0.92, 0.36), verts=rb1["verts"])
    rb2 = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(1.24, 0.12, 0.46), verts=rb2["verts"])
    bmesh.ops.rotate(s_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-18), 3, "X"), verts=rb2["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, 1.15, 0.58), verts=rb2["verts"])

    db = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(1.42, 0.36, 0.24), verts=db["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, -0.34, 0.78), verts=db["verts"])

    cc = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(0.20, 0.92, 0.18), verts=cc["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, -0.05, 0.34), verts=cc["verts"])

    link_mesh("Cabin_Seats_And_Dash", s_bm, mats["interior"], parent=int_group)

    sh_bm = bmesh.new()
    r_rod = bmesh.ops.create_cone(sh_bm, cap_ends=True, segments=6, radius1=0.013, radius2=0.013, depth=0.22)
    bmesh.ops.rotate(sh_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-12), 3, "X"), verts=r_rod["verts"])
    bmesh.ops.translate(sh_bm, vec=(0.0, -0.04, 0.52), verts=r_rod["verts"])
    link_mesh("Hurst_Shifter", sh_bm, mats["chrome"], parent=int_group)

    sw_pivot = create_empty("SteeringWheelPivot", (0.36, -0.18, 0.78), int_group)
    sw_pivot.rotation_euler = Euler((math.radians(66), 0, 0), "XYZ")

    col_bm = bmesh.new()
    bmesh.ops.create_cone(col_bm, cap_ends=True, segments=6, radius1=0.028, radius2=0.025, depth=0.26)
    bmesh.ops.translate(col_bm, vec=(0, 0, -0.13), verts=col_bm.verts)
    link_mesh("Steering_Column", col_bm, mats["trim_dark"], parent=sw_pivot)

    rim_bm = bmesh.new()
    segs = 12
    r_major, r_minor = 0.175, 0.016
    ring_verts = []
    for i in range(segs):
        a = (2 * math.pi * i) / segs
        ca, sa = math.cos(a), math.sin(a)
        sub_ring = []
        for j in range(6):
            b = (2 * math.pi * j) / 6
            rr = r_major + r_minor * math.cos(b)
            zz = r_minor * math.sin(b)
            sub_ring.append(rim_bm.verts.new(Vector((rr * ca, rr * sa, zz))))
        ring_verts.append(sub_ring)
    for i in range(segs):
        inext = (i + 1) % segs
        for j in range(6):
            jnext = (j + 1) % 6
            rim_bm.faces.new((ring_verts[i][j], ring_verts[inext][j], ring_verts[inext][jnext], ring_verts[i][jnext]))
    link_mesh("SteeringWheel_Rim", rim_bm, mats["wood_wheel"], parent=sw_pivot)

    spk_bm = bmesh.new()
    bmesh.ops.create_cone(spk_bm, cap_ends=True, segments=8, radius1=0.036, radius2=0.032, depth=0.035)
    for ang in (0, 180, -90):
        res = bmesh.ops.create_cube(spk_bm, size=1.0)
        bmesh.ops.scale(spk_bm, vec=(0.15, 0.028, 0.008), verts=res["verts"])
        bmesh.ops.translate(spk_bm, vec=(0.085, 0, 0), verts=res["verts"])
        bmesh.ops.rotate(spk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(ang), 3, "Z"), verts=res["verts"])
    link_mesh("SteeringWheel_Spokes", spk_bm, mats["chrome"], parent=sw_pivot)

    return int_group


# ---------------------------------------------------------------------------
# Low-Poly Chassis, 426 Hemi V8 Engine, Cooling Fan, Air Cleaner, Drivetrain
# ---------------------------------------------------------------------------
def build_chassis_engine_drivetrain(mats, root):
    mech_group = create_empty("MechanicsGroup", (0, 0, 0), root)

    ch_bm = bmesh.new()
    fp = bmesh.ops.create_cube(ch_bm, size=1.0)
    bmesh.ops.scale(ch_bm, vec=(1.40, 2.25, 0.035), verts=fp["verts"])
    bmesh.ops.translate(ch_bm, vec=(0, 0.05, 0.215), verts=fp["verts"])
    for rx in (-0.42, 0.42):
        rr = bmesh.ops.create_cube(ch_bm, size=1.0)
        bmesh.ops.scale(ch_bm, vec=(0.075, 4.05, 0.095), verts=rr["verts"])
        bmesh.ops.translate(ch_bm, vec=(rx, -0.05, 0.24), verts=rr["verts"])
    for cy, cz, cw in [(-2.02, 0.42, 1.10), (-1.42, 0.26, 1.00), (-0.65, 0.56, 1.34), (1.38, 0.30, 1.00)]:
        cm = bmesh.ops.create_cube(ch_bm, size=1.0)
        bmesh.ops.scale(ch_bm, vec=(cw, 0.06, 0.14 if cy != -0.65 else 0.52), verts=cm["verts"])
        bmesh.ops.translate(ch_bm, vec=(0, cy, cz), verts=cm["verts"])
    rad = bmesh.ops.create_cube(ch_bm, size=1.0)
    bmesh.ops.scale(ch_bm, vec=(0.74, 0.075, 0.44), verts=rad["verts"])
    bmesh.ops.translate(ch_bm, vec=(0, -1.96, 0.50), verts=rad["verts"])
    link_mesh("Chassis_Frame", ch_bm, mats["chassis"], parent=mech_group)

    eng_pivot = create_empty("EngineAssembly", (0.0, -1.36, 0.47), mech_group)

    ebm = bmesh.new()
    blk = bmesh.ops.create_cube(ebm, size=1.0)
    bmesh.ops.scale(ebm, vec=(0.34, 0.62, 0.30), verts=blk["verts"])
    pan = bmesh.ops.create_cube(ebm, size=1.0)
    bmesh.ops.scale(ebm, vec=(0.28, 0.56, 0.12), verts=pan["verts"])
    bmesh.ops.translate(ebm, vec=(0, 0, -0.18), verts=pan["verts"])
    for sign in (1.0, -1.0):
        hd = bmesh.ops.create_cube(ebm, size=1.0)
        bmesh.ops.scale(ebm, vec=(0.18, 0.58, 0.15), verts=hd["verts"])
        bmesh.ops.rotate(ebm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * 42), 3, "Y"), verts=hd["verts"])
        bmesh.ops.translate(ebm, vec=(sign * 0.19, 0.0, 0.15), verts=hd["verts"])
    link_mesh("V8_EngineBlock", ebm, mats["hemi_orange"], parent=eng_pivot)

    vbm = bmesh.new()
    for sign in (1.0, -1.0):
        vc = bmesh.ops.create_cube(vbm, size=1.0)
        bmesh.ops.scale(vbm, vec=(0.16, 0.56, 0.085), verts=vc["verts"])
        bmesh.ops.rotate(vbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * 42), 3, "Y"), verts=vc["verts"])
        bmesh.ops.translate(vbm, vec=(sign * 0.25, 0.0, 0.21), verts=vc["verts"])
    link_mesh("V8_ValveCovers", vbm, mats["trim_dark"], parent=eng_pivot)

    ibm = bmesh.new()
    im = bmesh.ops.create_cube(ibm, size=1.0)
    bmesh.ops.scale(ibm, vec=(0.28, 0.48, 0.12), verts=im["verts"])
    bmesh.ops.translate(ibm, vec=(0, 0.0, 0.20), verts=im["verts"])
    ac = bmesh.ops.create_cone(ibm, cap_ends=True, segments=10, radius1=0.20, radius2=0.19, depth=0.085)
    bmesh.ops.translate(ibm, vec=(0, 0.02, 0.31), verts=ac["verts"])
    wp = bmesh.ops.create_cone(ibm, cap_ends=True, segments=8, radius1=0.06, radius2=0.06, depth=0.08)
    bmesh.ops.rotate(ibm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=wp["verts"])
    bmesh.ops.translate(ibm, vec=(0, -0.34, 0.08), verts=wp["verts"])
    link_mesh("V8_IntakeAndPulleys", ibm, mats["cast_alu"], parent=eng_pivot)

    fan_pivot = create_empty("EngineFanPivot", (0.0, -0.40, 0.08), eng_pivot)
    fbm = bmesh.new()
    bmesh.ops.create_cone(fbm, cap_ends=True, segments=8, radius1=0.04, radius2=0.04, depth=0.04)
    bmesh.ops.rotate(fbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=fbm.verts)
    for b_idx in range(6):
        bl = bmesh.ops.create_cube(fbm, size=1.0)
        bmesh.ops.scale(fbm, vec=(0.14, 0.012, 0.042), verts=bl["verts"])
        bmesh.ops.rotate(fbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(30), 3, "X"), verts=bl["verts"])
        bmesh.ops.translate(fbm, vec=(0.10, 0, 0), verts=bl["verts"])
        bmesh.ops.rotate(fbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(b_idx * 60), 3, "Y"), verts=bl["verts"])
    link_mesh("Engine_CoolingFan", fbm, mats["trim_dark"], parent=fan_pivot)

    shk_pivot = create_empty("ShakerScoopPivot", (0.0, 0.02, 0.265), eng_pivot)
    ac_bm = bmesh.new()
    ac_res = bmesh.ops.create_cone(ac_bm, cap_ends=True, segments=10, radius1=0.20, radius2=0.19, depth=0.054)
    bmesh.ops.translate(ac_bm, vec=(0.0, 0.0, 0.0), verts=ac_res["verts"])
    for sn_x in (-0.085, 0.085):
        sn = bmesh.ops.create_cube(ac_bm, size=1.0)
        bmesh.ops.scale(ac_bm, vec=(0.046, 0.12, 0.032), verts=sn["verts"])
        bmesh.ops.translate(ac_bm, vec=(sn_x, -0.12, -0.005), verts=sn["verts"])
    bmesh.ops.recalc_face_normals(ac_bm, faces=ac_bm.faces)
    link_mesh("Engine_AirCleaner", ac_bm, [mats["chrome"], mats["trim_dark"]], parent=shk_pivot)

    ex_bm = bmesh.new()

    def add_pipe(pts, radius=0.026, segs=6):
        prev_ring = None
        for idx, pt in enumerate(pts):
            tangent = (pts[idx + 1] - pt).normalized() if idx < len(pts) - 1 else (pt - pts[idx - 1]).normalized()
            quat = tangent.to_track_quat("Z", "Y")
            ring = [
                ex_bm.verts.new(
                    pt
                    + (
                        quat
                        @ Vector(
                            (
                                radius * math.cos(2 * math.pi * k / segs),
                                radius * math.sin(2 * math.pi * k / segs),
                                0,
                            )
                        )
                    )
                )
                for k in range(segs)
            ]
            if prev_ring is not None:
                for k in range(segs):
                    kn = (k + 1) % segs
                    ex_bm.faces.new((prev_ring[k], prev_ring[kn], ring[kn], ring[k]))
            prev_ring = ring

    for sign in (1.0, -1.0):
        for hy in (-1.52, -1.41, -1.30, -1.19):
            add_pipe(
                [
                    Vector((sign * 0.25, hy, 0.56)),
                    Vector((sign * 0.34, hy + 0.04, 0.44)),
                    Vector((sign * 0.31, -1.18, 0.24)),
                ],
                radius=0.020,
                segs=6,
            )
        add_pipe(
            [
                Vector((sign * 0.31, -1.18, 0.24)),
                Vector((sign * 0.25, -0.55, 0.195)),
                Vector((sign * 0.26, 0.58, 0.190)),
                Vector((sign * 0.29, 1.05, 0.225)),
                Vector((sign * 0.32, 1.38, 0.41)),
                Vector((sign * 0.40, 1.68, 0.28)),
                Vector((sign * 0.48, 1.88, 0.270)),
                Vector((sign * 0.505, 2.28, 0.285)),
            ],
            radius=0.026,
            segs=6,
        )

    bmesh.ops.recalc_face_normals(ex_bm, faces=ex_bm.faces)
    link_mesh("Exhaust_Headers_And_RearPipes", ex_bm, mats["exhaust_steel"], parent=mech_group)

    muf_bm = bmesh.new()
    for sign in (1.0, -1.0):
        muf = bmesh.ops.create_cone(muf_bm, cap_ends=True, segments=8, radius1=0.075, radius2=0.075, depth=0.35)
        bmesh.ops.rotate(muf_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=muf["verts"])
        bmesh.ops.scale(muf_bm, vec=(1.12, 1.0, 0.68), verts=muf["verts"])
        bmesh.ops.translate(muf_bm, vec=(sign * 0.49, 2.02, 0.265), verts=muf["verts"])
    link_mesh("Exhaust_RearMufflers", muf_bm, mats["exhaust_steel"], parent=mech_group)

    tr_bm = bmesh.new()
    bell = bmesh.ops.create_cone(tr_bm, cap_ends=True, segments=8, radius1=0.17, radius2=0.11, depth=0.35)
    bmesh.ops.rotate(tr_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=bell["verts"])
    bmesh.ops.translate(tr_bm, vec=(0, -0.88, 0.36), verts=bell["verts"])
    tbox = bmesh.ops.create_cube(tr_bm, size=1.0)
    bmesh.ops.scale(tr_bm, vec=(0.20, 0.42, 0.20), verts=tbox["verts"])
    bmesh.ops.translate(tr_bm, vec=(0, -0.52, 0.34), verts=tbox["verts"])
    link_mesh("Transmission_4Speed", tr_bm, mats["cast_alu"], parent=mech_group)

    ds_pivot = create_empty("DriveshaftPivot", (0.0, 0.54, 0.335), mech_group)
    ds_bm = bmesh.new()
    bmesh.ops.create_cone(ds_bm, cap_ends=True, segments=8, radius1=0.042, radius2=0.042, depth=1.62)
    bmesh.ops.rotate(ds_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=ds_bm.verts)
    link_mesh("Driveshaft_Tube", ds_bm, mats["chassis"], parent=ds_pivot)

    return mech_group


# ---------------------------------------------------------------------------
# Low-Poly Suspension, Big Brakes & Low-Profile Concave Split-5 Forged Wheels
# ---------------------------------------------------------------------------
def create_lowpoly_wheel(name, mats, parent, radius=0.345, width=0.265, is_left=True):
    sign = 1.0 if is_left else -1.0
    wheel_spin = create_empty(name, (0, 0, 0), parent)

    t_bm = bmesh.new()
    # Low-profile 20"/21"-style forged performance ratio (~21.5% sidewall vs ~30.5% previously)
    r_rim = radius * 0.785
    r_outer = radius
    sw_h = r_outer - r_rim
    hw = width * 0.5
    prof = [
        (r_rim - 0.004, -hw * 0.86),
        (r_rim + 0.008, -hw * 0.995),
        (r_rim + sw_h * 0.44, -hw * 1.015),
        (r_outer - sw_h * 0.22, -hw * 0.970),
        (r_outer, -hw * 0.87),
        (r_outer, hw * 0.87),
        (r_outer - sw_h * 0.22, hw * 0.970),
        (r_rim + sw_h * 0.44, hw * 1.015),
        (r_rim + 0.008, hw * 0.995),
        (r_rim - 0.004, hw * 0.86),
    ]
    segs = 36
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

    # Stepped Forged Two-Tone Alloy Barrel: crisp diamond-cut outer lip + dark anthracite inner dish
    rim_bm = bmesh.new()
    outer_lip_x = sign * (hw * 0.94)
    lip_step_x = sign * (hw * 0.64)
    spoke_seat_x = sign * (hw * 0.50)
    inner_lip_x = -sign * (hw * 0.84)
    rim_prof = [
        (r_rim + 0.006, outer_lip_x),          # 0: outer lip flange crest (machined)
        (r_rim - 0.011, outer_lip_x),          # 1: outer lip face (machined)
        (r_rim - 0.015, lip_step_x),           # 2: chamfered outer step lip (machined)
        (r_rim - 0.022, spoke_seat_x),         # 3: spoke drop pocket (dark)
        (r_rim - 0.024, inner_lip_x * 0.92),   # 4: deep inner barrel bed (dark)
        (r_rim + 0.005, inner_lip_x),          # 5: inner bead flange (dark)
        (r_rim - 0.008, inner_lip_x),          # 6: inner flange back (dark)
        (r_rim - 0.032, inner_lip_x * 0.90),   # 7: inner barrel wall (dark)
        (r_rim - 0.032, spoke_seat_x),         # 8: inner barrel step (dark)
        (r_rim - 0.018, lip_step_x),           # 9: lip step wall (dark)
        (r_rim - 0.002, sign * (hw * 0.80)),   # 10: bead seat under tire (machined)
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
            if sign > 0:
                f = rim_bm.faces.new((rrings[i][j], rrings[inext][j], rrings[inext][jn], rrings[i][jn]))
            else:
                f = rim_bm.faces.new((rrings[i][jn], rrings[inext][jn], rrings[inext][j], rrings[i][j]))
            f.material_index = 0 if j in (0, 1, 2, 10) else 1
    bmesh.ops.recalc_face_normals(rim_bm, faces=rim_bm.faces)
    link_mesh(
        name + "_AlloyBarrel",
        rim_bm,
        [mats["wheel_machined"], mats["wheel_dark_pocket"]],
        parent=wheel_spin,
        smooth_angle_deg=42,
    )

    # Concave Forged Split-5 Y-Spoke Spider (tapered 6-sided beveled spokes + deep center hub + badge)
    spk_bm = bmesh.new()
    lug_bm = bmesh.new()
    hub_x = sign * (hw * 0.22)
    rim_attach_x = sign * (hw * 0.66)

    # Recessed forged hub bowl & machined center-cap collar
    hub_base = bmesh.ops.create_cone(spk_bm, cap_ends=True, segments=15, radius1=0.072, radius2=0.064, depth=0.036)
    bmesh.ops.rotate(spk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=hub_base["verts"])
    bmesh.ops.translate(spk_bm, vec=(hub_x + sign * 0.004, 0, 0), verts=hub_base["verts"])
    for f in spk_bm.faces:
        f.material_index = 1

    cap_ring = bmesh.ops.create_cone(spk_bm, cap_ends=True, segments=15, radius1=0.035, radius2=0.033, depth=0.018)
    bmesh.ops.rotate(spk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=cap_ring["verts"])
    bmesh.ops.translate(spk_bm, vec=(hub_x + sign * 0.022, 0, 0), verts=cap_ring["verts"])
    cap_ring_verts = set(cap_ring["verts"])
    for f in spk_bm.faces:
        if any(v in cap_ring_verts for v in f.verts):
            f.material_index = 2

    cap_badge = bmesh.ops.create_cone(spk_bm, cap_ends=True, segments=15, radius1=0.024, radius2=0.022, depth=0.008)
    bmesh.ops.rotate(spk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=cap_badge["verts"])
    bmesh.ops.translate(spk_bm, vec=(hub_x + sign * 0.031, 0, 0), verts=cap_badge["verts"])
    cap_badge_verts = set(cap_badge["verts"])
    for f in spk_bm.faces:
        if any(v in cap_badge_verts for v in f.verts):
            f.material_index = 3

    # 5 Sculpted Concave Split-5 Y-Spoke Clusters (10 tapered, beveled spokes)
    r_in = 0.056
    r_out = r_rim - 0.017
    t_steps = (0.0, 0.34, 0.72, 1.0)
    splay_degs = (9.5, 13.0, 15.2, 16.5)

    for k in range(5):
        base_deg = k * 72.0
        for sub_sign in (-1.0, 1.0):
            spoke_rings = []
            for idx_t, t in enumerate(t_steps):
                rr = r_in + (r_out - r_in) * t
                ang = math.radians(base_deg + sub_sign * splay_degs[idx_t])
                ca, sa = math.cos(ang), math.sin(ang)
                cy_pt = rr * sa
                cz_pt = rr * ca
                # Tangential direction perpendicular to radial vector in YZ plane
                ty, tz = ca, -sa
                # Concave dish sweep from deep hub out to stepped barrel lip
                x_front = hub_x + (rim_attach_x - hub_x) * (t ** 1.22)
                w_top = 0.0110 - 0.0022 * t
                w_bot = 0.0150 - 0.0026 * t
                thick = 0.022 - 0.004 * t
                ring_coords = [
                    Vector((x_front, cy_pt + w_top * ty, cz_pt + w_top * tz)),
                    Vector((x_front, cy_pt - w_top * ty, cz_pt - w_top * tz)),
                    Vector((x_front - sign * 0.006, cy_pt - w_bot * ty, cz_pt - w_bot * tz)),
                    Vector((x_front - sign * thick, cy_pt - w_bot * 0.70 * ty, cz_pt - w_bot * 0.70 * tz)),
                    Vector((x_front - sign * thick, cy_pt + w_bot * 0.70 * ty, cz_pt + w_bot * 0.70 * tz)),
                    Vector((x_front - sign * 0.006, cy_pt + w_bot * ty, cz_pt + w_bot * tz)),
                ]
                spoke_rings.append([spk_bm.verts.new(c) for c in ring_coords])

            for s_i in range(len(spoke_rings) - 1):
                r0 = spoke_rings[s_i]
                r1 = spoke_rings[s_i + 1]
                for p_j in range(6):
                    p_jn = (p_j + 1) % 6
                    if sign > 0:
                        f = spk_bm.faces.new((r0[p_j], r1[p_j], r1[p_jn], r0[p_jn]))
                    else:
                        f = spk_bm.faces.new((r0[p_jn], r1[p_jn], r1[p_j], r0[p_j]))
                    # Front forged ridge & upper bevels in satin titanium alloy, rear pockets dark
                    f.material_index = 0 if p_j in (0, 1, 5) else 1

            # Cap root and outer barrel butt cleanly
            f_start = spk_bm.faces.new(list(reversed(spoke_rings[0])) if sign > 0 else spoke_rings[0])
            f_start.material_index = 1
            f_end = spk_bm.faces.new(spoke_rings[-1] if sign > 0 else list(reversed(spoke_rings[-1])))
            f_end.material_index = 1

    # 5 Recessed Chrome Lug Nuts centered in the 5-lug pockets
    for k in range(5):
        lug_ang = math.radians(k * 72 + 36)
        lug = bmesh.ops.create_cone(lug_bm, cap_ends=True, segments=6, radius1=0.0085, radius2=0.0078, depth=0.018)
        bmesh.ops.rotate(lug_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=lug["verts"])
        bmesh.ops.translate(
            lug_bm,
            vec=(hub_x + sign * 0.024, 0.048 * math.sin(lug_ang), 0.048 * math.cos(lug_ang)),
            verts=lug["verts"],
        )

    bmesh.ops.recalc_face_normals(spk_bm, faces=spk_bm.faces)
    link_mesh(
        name + "_AlloySpokes",
        spk_bm,
        [mats["wheel_spoke"], mats["wheel_dark_pocket"], mats["wheel_machined"], mats["caliper_red"]],
        parent=wheel_spin,
    )
    link_mesh(name + "_LugNuts", lug_bm, mats["chrome"], parent=wheel_spin)

    # Large Two-Piece Slotted Performance Brake Rotor (visible through open Split-5 Y-spokes)
    rot_bm = bmesh.new()
    r_rot = r_rim * 0.805
    rot_x = sign * (hw * 0.04)
    rot_disc = bmesh.ops.create_cone(rot_bm, cap_ends=True, segments=24, radius1=r_rot, radius2=r_rot, depth=0.022)
    bmesh.ops.rotate(rot_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=rot_disc["verts"])
    bmesh.ops.translate(rot_bm, vec=(rot_x, 0, 0), verts=rot_disc["verts"])
    for f in rot_bm.faces:
        f.material_index = 0

    rot_hat = bmesh.ops.create_cone(rot_bm, cap_ends=True, segments=16, radius1=0.095, radius2=0.088, depth=0.032)
    bmesh.ops.rotate(rot_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=rot_hat["verts"])
    bmesh.ops.translate(rot_bm, vec=(rot_x + sign * 0.008, 0, 0), verts=rot_hat["verts"])
    rot_hat_verts = set(rot_hat["verts"])
    for f in rot_bm.faces:
        if any(v in rot_hat_verts for v in f.verts):
            f.material_index = 1

    bmesh.ops.recalc_face_normals(rot_bm, faces=rot_bm.faces)
    link_mesh(name + "_BigRotor", rot_bm, [mats["brake_rotor"], mats["wheel_dark_pocket"]], parent=wheel_spin)

    return wheel_spin


def build_suspension_and_wheels(mats, root):
    susp_group = create_empty("SuspensionAndWheels", (0, 0, 0), root)

    for tag, sign in [("FL", 1.0), ("FR", -1.0)]:
        susp_travel = create_empty(
            f"Suspension_{tag}", (sign * WHEEL_TRACK_FRONT, WHEEL_FRONT_Y, WHEEL_RADIUS_F), susp_group
        )

        arm_bm = bmesh.new()
        for az, aw in [(0.11, 0.020), (-0.09, 0.024)]:
            for ay in (-0.12, 0.12):
                arm = bmesh.ops.create_cube(arm_bm, size=1.0)
                bmesh.ops.scale(arm_bm, vec=(0.36, aw, aw), verts=arm["verts"])
                bmesh.ops.rotate(
                    arm_bm,
                    cent=(0, 0, 0),
                    matrix=Matrix.Rotation(math.radians(sign * (18 if ay < 0 else -18)), 3, "Z"),
                    verts=arm["verts"],
                )
                bmesh.ops.translate(arm_bm, vec=(-sign * 0.22, ay * 0.5, az), verts=arm["verts"])
        link_mesh(f"ControlArms_{tag}", arm_bm, mats["chassis"], parent=susp_travel)

        coil_bm = bmesh.new()
        for k in range(5):
            ring = bmesh.ops.create_cone(coil_bm, cap_ends=False, segments=6, radius1=0.044, radius2=0.044, depth=0.016)
            bmesh.ops.translate(coil_bm, vec=(-sign * 0.22, 0.0, -0.02 + k * 0.050), verts=ring["verts"])
        link_mesh(f"CoilSpring_{tag}", coil_bm, mats["coil_blue"], parent=susp_travel)

        steer_knuckle = create_empty(f"SteerKnuckle_{tag}", (0, 0, 0), susp_travel)

        # Sculpted 6-piston Brembo-style red caliper aligned to the larger 0.805*r_rim rotor
        cal_bm = bmesh.new()
        c_main = bmesh.ops.create_cube(cal_bm, size=1.0)
        bmesh.ops.scale(cal_bm, vec=(0.056, 0.088, 0.165), verts=c_main["verts"])
        bmesh.ops.rotate(cal_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(34), 3, "X"), verts=c_main["verts"])
        bmesh.ops.translate(cal_bm, vec=(sign * 0.010, 0.156, 0.106), verts=c_main["verts"])
        c_bridge = bmesh.ops.create_cube(cal_bm, size=1.0)
        bmesh.ops.scale(cal_bm, vec=(0.064, 0.052, 0.115), verts=c_bridge["verts"])
        bmesh.ops.rotate(cal_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(34), 3, "X"), verts=c_bridge["verts"])
        bmesh.ops.translate(cal_bm, vec=(sign * 0.014, 0.148, 0.100), verts=c_bridge["verts"])
        link_mesh(f"BrakeCaliper_{tag}", cal_bm, mats["caliper_red"], parent=steer_knuckle)

        create_lowpoly_wheel(
            f"Wheel_{tag}", mats, steer_knuckle, radius=WHEEL_RADIUS_F, width=0.265, is_left=(sign > 0)
        )

    rear_axle_pivot = create_empty("RearAxleAssembly", (0, WHEEL_REAR_Y, WHEEL_RADIUS_R), susp_group)
    ax_bm = bmesh.new()
    tube = bmesh.ops.create_cone(ax_bm, cap_ends=True, segments=8, radius1=0.045, radius2=0.045, depth=1.50)
    bmesh.ops.rotate(ax_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=tube["verts"])
    diff = bmesh.ops.create_icosphere(ax_bm, subdivisions=1, radius=0.125)
    bmesh.ops.scale(ax_bm, vec=(1.0, 1.25, 1.0), verts=diff["verts"])
    for sign in (1.0, -1.0):
        ls = bmesh.ops.create_cube(ax_bm, size=1.0)
        bmesh.ops.scale(ax_bm, vec=(0.06, 0.95, 0.032), verts=ls["verts"])
        bmesh.ops.translate(ax_bm, vec=(sign * 0.54, 0.0, -0.04), verts=ls["verts"])
    link_mesh("Rear_LiveAxle_And_Leafs", ax_bm, mats["chassis"], parent=rear_axle_pivot)

    for tag, sign in [("RL", 1.0), ("RR", -1.0)]:
        susp_rear = create_empty(
            f"Suspension_{tag}", (sign * WHEEL_TRACK_REAR, WHEEL_REAR_Y, WHEEL_RADIUS_R), susp_group
        )
        cal_bm = bmesh.new()
        c_main = bmesh.ops.create_cube(cal_bm, size=1.0)
        bmesh.ops.scale(cal_bm, vec=(0.056, 0.084, 0.155), verts=c_main["verts"])
        bmesh.ops.rotate(cal_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-34), 3, "X"), verts=c_main["verts"])
        bmesh.ops.translate(cal_bm, vec=(sign * 0.010, -0.158, 0.106), verts=c_main["verts"])
        c_bridge = bmesh.ops.create_cube(cal_bm, size=1.0)
        bmesh.ops.scale(cal_bm, vec=(0.064, 0.050, 0.108), verts=c_bridge["verts"])
        bmesh.ops.rotate(cal_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-34), 3, "X"), verts=c_bridge["verts"])
        bmesh.ops.translate(cal_bm, vec=(sign * 0.014, -0.150, 0.100), verts=c_bridge["verts"])
        link_mesh(f"BrakeCaliper_{tag}", cal_bm, mats["caliper_red"], parent=susp_rear)

        create_lowpoly_wheel(
            f"Wheel_{tag}", mats, susp_rear, radius=WHEEL_RADIUS_R, width=0.305, is_left=(sign > 0)
        )


# ---------------------------------------------------------------------------
# Studio Floor & Three-Point Studio Render for Multi-Angle Verification
# ---------------------------------------------------------------------------
def setup_studio_preview_scene():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.use_denoising = False
    scene.cycles.samples = 24
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540

    # Crisp graphic crease outlines in preview renders matching reference style (does NOT affect GLB)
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
    car_root = create_empty("Challenger_RT_Root", (0, 0, 0))

    body_group, _ = build_body_and_panels(mats, car_root)
    int_group = build_interior(mats, car_root)
    mech_group = build_chassis_engine_drivetrain(mats, car_root)
    build_suspension_and_wheels(mats, car_root)

    # Grounded muscle-car widebody stance (-4.6 cm body drop over grounded tires)
    for grp in (body_group, int_group, mech_group):
        grp.location.z = -0.046

    total_verts = 0
    total_faces = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            total_verts += len(obj.data.vertices)
            total_faces += len(obj.data.polygons)
    print(f"LOWPOLY_STATS verts={total_verts} faces={total_faces}")

    os.makedirs("public/models", exist_ok=True)
    os.makedirs("godot_project/assets", exist_ok=True)
    os.makedirs("public/assets", exist_ok=True)

    blend_path = os.path.abspath("public/models/challenger_rt.blend")
    glb_path = os.path.abspath("public/models/challenger_rt.glb")
    godot_glb_path = os.path.abspath("godot_project/assets/challenger_rt.glb")

    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    shutil.copyfile(glb_path, godot_glb_path)
    print("EXPORTED_LOWPOLY_GLB_SUCCESS to public and godot assets")

    _, cam = setup_studio_preview_scene()

    # 1. Isometric Front (full bumper-to-bumper framing matching top-right reference angle)
    cam.data.type = "PERSP"
    cam.data.lens = 48
    look_at(cam, (-5.1, -5.4, 2.30), (0.0, 0.0, 0.56))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/blender_preview_front.png")
    bpy.ops.render.render(write_still=True)

    # 2. Isometric Rear (full bumper-to-bumper framing matching top-left reference angle)
    look_at(cam, (5.1, 5.4, 2.35), (0.0, 0.05, 0.56))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/blender_preview_rear.png")
    bpy.ops.render.render(write_still=True)

    # 3. Orthographic Front, Rear & Top (matching bottom 3 reference panels)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.65
    look_at(cam, (0.0, -6.5, 0.62), (0.0, 0.0, 0.62))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/blender_preview_ortho_front.png")
    bpy.ops.render.render(write_still=True)

    look_at(cam, (0.0, 6.5, 0.64), (0.0, 0.0, 0.64))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/blender_preview_ortho_rear.png")
    bpy.ops.render.render(write_still=True)

    cam.data.ortho_scale = 5.4
    look_at(cam, (0.0, 0.0, 7.5), (0.0, 0.0, 0.0))
    cam.rotation_euler = Euler((0.0, 0.0, math.radians(-90)), "XYZ")
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/blender_preview_top.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
