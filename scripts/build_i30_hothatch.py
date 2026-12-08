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
    # Performance Sky Blue matching reference sheet (#6fa4d8 in sRGB)
    mats["paint"] = make_material(
        "CarPaint_PerformanceBlue",
        base_color=(0.155, 0.375, 0.690),
        metallic=0.14,
        roughness=0.35,
        clearcoat=0.25,
        clearcoat_roughness=0.18,
    )
    # Gloss / satin black exterior trim (roof spoiler, mirrors, window frames, grille, skirts)
    mats["trim_dark"] = make_material(
        "Trim_DarkAnodized",
        base_color=(0.022, 0.024, 0.030),
        metallic=0.18,
        roughness=0.42,
        clearcoat=0.18,
        clearcoat_roughness=0.25,
    )
    mats["tail_matte_black"] = make_material(
        "TailPanel_MatteBlack",
        base_color=(0.016, 0.018, 0.024),
        metallic=0.10,
        roughness=0.58,
    )
    mats["accent_red"] = make_material(
        "Accent_SportRed",
        base_color=(0.68, 0.022, 0.020),
        metallic=0.12,
        roughness=0.30,
        clearcoat=0.28,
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
    )
    mats["rubber"] = make_material(
        "Tire_Rubber",
        base_color=(0.022, 0.024, 0.029),
        metallic=0.02,
        roughness=0.82,
    )
    mats["glass"] = make_material(
        "Cabin_Glass",
        base_color=(0.016, 0.022, 0.032),
        metallic=0.02,
        roughness=0.38,
        clearcoat=0.08,
        clearcoat_roughness=0.24,
        alpha=0.97,
    )
    bsdf_glass = mats["glass"].node_tree.nodes.get("Principled BSDF")
    if bsdf_glass and "Specular" in bsdf_glass.inputs:
        bsdf_glass.inputs["Specular"].default_value = 0.18
    mats["interior"] = make_material(
        "Interior_Vinyl",
        base_color=(0.042, 0.044, 0.050),
        metallic=0.04,
        roughness=0.68,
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
        base_color=(0.86, 0.90, 0.96),
        metallic=0.08,
        roughness=0.14,
        emission=(0.90, 0.94, 1.0),
        emission_strength=0.95,
    )
    mats["taillight_lamp"] = make_material(
        "Lamp_Taillight",
        base_color=(0.58, 0.028, 0.014),
        metallic=0.04,
        roughness=0.16,
        emission=(1.0, 0.12, 0.04),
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
# Car faces -Y (nose = -2.17, tail = +2.17). +Z = Up. +X = Driver Left.
# ---------------------------------------------------------------------------
WHEEL_FRONT_Y = -1.32
WHEEL_REAR_Y = 1.33
WHEEL_RADIUS_F = 0.335
WHEEL_RADIUS_R = 0.335
WHEEL_TRACK_FRONT = 0.800
WHEEL_TRACK_REAR = 0.808
ARCH_RADIUS_F = 0.388
ARCH_RADIUS_R = 0.390

ARCH_DEGS = (-10.0, 18.0, 46.0, 75.0, 105.0, 134.0, 162.0, 190.0)
CENTER_DECK_X = [-0.58, -0.32, 0.0, 0.32, 0.58]


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def nose_sweep_y(x):
    """Curved aerodynamic hatchback front bumper nose (matches top-down reference)."""
    nx = min(1.0, abs(x) / 0.88)
    return -2.17 + 0.245 * (nx * nx)


def tail_sweep_y(x):
    """Rounded European hot hatch rear bumper wrap (matches top-down reference)."""
    nx = min(1.0, abs(x) / 0.88)
    return 2.17 - 0.165 * (nx * nx)


def body_profile_at_y(y):
    """Modern crisp 5-door hot hatch cross-section matching all 6 reference views."""
    nose_taper = 1.0 - 0.145 * (1.0 - smoothstep(-2.17, -1.42, y))
    tail_taper = 1.0 - 0.110 * smoothstep(1.48, 2.17, y)

    front_flare = 0.036 * math.exp(-((y + 1.32) ** 2) / 0.22)
    rear_flare = 0.048 * math.exp(-((y - 1.33) ** 2) / 0.26)
    door_pinch = -0.012 * math.exp(-((y - 0.10) ** 2) / 0.42)

    hw_shoulder = (0.875 + front_flare + rear_flare + door_pinch) * nose_taper * tail_taper
    hw_mid = hw_shoulder + 0.022
    hw_sill = hw_shoulder - 0.032
    hw_crown = hw_shoulder - 0.105

    if y < -1.68:
        z_sill = 0.205 + 0.055 * (1.0 - smoothstep(-2.17, -1.68, y))
    elif y > 1.68:
        z_sill = 0.205 + 0.115 * smoothstep(1.68, 2.17, y)
    else:
        z_sill = 0.205

    # Rising sporty beltline from sloped hood back to rear hatch, tapering cleanly at nose & tail
    belt_slope = 0.068 * smoothstep(-0.72, 1.56, y) - 0.032 * smoothstep(1.75, 2.17, y)
    nose_drop = -0.225 * (1.0 - smoothstep(-2.17, -0.72, y))

    z_belt = 0.905 + belt_slope + nose_drop
    z_shoulder = z_belt - 0.055
    z_mid = 0.505 + 0.070 * smoothstep(0.35, 1.72, y) - 0.085 * (1.0 - smoothstep(-2.17, -1.35, y))
    z_crown_edge = z_belt + 0.028

    if y < -0.68:
        z_crown_center = z_crown_edge + 0.030 * smoothstep(-2.14, -0.74, y)
    else:
        z_crown_center = z_crown_edge + 0.020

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
        zz = max(0.205, z_center + r_arch * math.sin(ang))
        pts.append((yy, zz))
    return pts


def deck_z_at(x, y):
    p = body_profile_at_y(y)
    t = min(1.0, abs(x) / 0.58)
    z = p["z_crown_center"] * (1.0 - t * t * 0.30) + p["z_crown_edge"] * (t * t * 0.30)
    # Crisp twin hood creases flanking the center dome
    if -1.96 <= y <= -0.72 and 0.20 <= abs(x) <= 0.45:
        ridge = 1.0 - abs(abs(x) - 0.32) / 0.13
        lng = smoothstep(-1.96, -1.65, y) * (1.0 - 0.3 * smoothstep(-1.02, -0.72, y))
        z += 0.012 * max(0.0, ridge) * lng
    return z


def build_body_and_panels(mats, root):
    body_group = create_empty("BodyShell", (0, 0, 0), root)
    bm = bmesh.new()

    front_arch = arch_points(WHEEL_FRONT_Y, ARCH_RADIUS_F, WHEEL_RADIUS_F)
    rear_arch = arch_points(WHEEL_REAR_Y, ARCH_RADIUS_R, WHEEL_RADIUS_R)

    front_stations = [
        (-2.02, None),
        (-1.80, None),
        *[(yy, zz) for yy, zz in front_arch],
        (-0.80, None),
        (-0.58, None),
    ]
    rocker_stations = [-0.58, -0.26, 0.04, 0.34]
    rear_door_stations = [0.34, 0.64, 0.90]
    rear_quarter_stations = [
        (0.90, None),
        *[(yy, zz) for yy, zz in rear_arch],
        (1.80, None),
        (1.98, None),
        (2.10, None),
    ]

    p_n = body_profile_at_y(-2.02)
    p_tail = body_profile_at_y(2.10)

    def build_side_section(stations, sign, mode="full"):
        grid = []
        for item in stations:
            if mode in ("rocker", "rear_door"):
                y, arch_z = item, None
            else:
                y, arch_z = item
            p = body_profile_at_y(y)

            if mode == "rocker":
                pts = [
                    Vector((sign * (p["hw_sill"] - 0.12), y, 0.200)),
                    Vector((sign * p["hw_sill"], y, 0.205)),
                    Vector((sign * (p["hw_sill"] + 0.022), y, 0.285)),
                    Vector((sign * (p["hw_sill"] - 0.060), y, 0.296)),
                ]
            elif mode == "rear_door":
                z_mid = min(p["z_shoulder"] - 0.06, max(0.32, p["z_mid"]))
                pts = [
                    Vector((sign * (p["hw_sill"] - 0.12), y, 0.200)),
                    Vector((sign * p["hw_sill"], y, 0.205)),
                    Vector((sign * (p["hw_sill"] + 0.022), y, 0.285)),
                    Vector((sign * p["hw_mid"], y, z_mid)),
                    Vector((sign * p["hw_shoulder"], y, p["z_shoulder"])),
                    Vector((sign * p["hw_crown"], y, p["z_crown_edge"])),
                    Vector((sign * (p["hw_crown"] - 0.060), y, p["z_belt"] - 0.01)),
                ]
            else:
                z_low = max(p["z_sill"], arch_z) if arch_z is not None else p["z_sill"]
                z_mid = min(p["z_shoulder"] - 0.06, max(z_low + 0.04, p["z_mid"]))
                if arch_z is not None:
                    hw_low = p["hw_mid"] - 0.012
                elif y > 1.68:
                    t_post = smoothstep(1.68, 2.10, y)
                    hw_low = (p["hw_mid"] - 0.012) * (1.0 - t_post) + p["hw_sill"] * t_post
                elif y < -1.68:
                    t_pre = smoothstep(-1.68, -2.02, y)
                    hw_low = (p["hw_mid"] - 0.012) * (1.0 - t_pre) + p["hw_sill"] * t_pre
                else:
                    hw_low = p["hw_sill"]
                inner_lip = hw_low - 0.080
                is_nose_tip = y < -1.98
                is_tail_tip = y > 2.06
                y_sill = nose_sweep_y(hw_low) if is_nose_tip else (tail_sweep_y(hw_low) if is_tail_tip else y)
                y_mid = nose_sweep_y(p["hw_mid"]) if is_nose_tip else (tail_sweep_y(p["hw_mid"]) if is_tail_tip else y)
                y_sho = nose_sweep_y(p["hw_shoulder"]) if is_nose_tip else (tail_sweep_y(p["hw_shoulder"]) if is_tail_tip else y)
                y_crw = nose_sweep_y(p["hw_crown"]) if is_nose_tip else (tail_sweep_y(p["hw_crown"]) if is_tail_tip else y)
                if y < -0.73:
                    top_x = 0.58
                elif y <= -0.57:
                    top_x = 0.675
                elif y < 1.35:
                    top_x = p["hw_crown"] - 0.060
                else:
                    top_x = p["hw_crown"] - 0.018
                y_top = nose_sweep_y(top_x) + (0.048 if is_nose_tip else 0.0) if is_nose_tip else (tail_sweep_y(top_x) if is_tail_tip else y)
                z_top = deck_z_at(min(0.58, top_x), y_top) if y < -0.57 else (p["z_belt"] - 0.004)

                pts = [
                    Vector((sign * inner_lip, y_sill, z_low - 0.008)),
                    Vector((sign * hw_low, y_sill, z_low)),
                    Vector((sign * p["hw_mid"], y_mid, z_mid)),
                    Vector((sign * p["hw_shoulder"], y_sho, p["z_shoulder"])),
                    Vector((sign * p["hw_crown"], y_crw, p["z_crown_edge"])),
                    Vector((sign * top_x, y_top, z_top)),
                ]
            grid.append([bm.verts.new(pt) for pt in pts])

        for i in range(len(grid) - 1):
            for j in range(len(grid[i]) - 1):
                v1, v2 = grid[i][j], grid[i][j + 1]
                v3, v4 = grid[i + 1][j + 1], grid[i + 1][j]
                f = bm.faces.new((v1, v2, v3, v4) if sign > 0 else (v4, v3, v2, v1))
                if mode in ("rocker", "rear_door") and j in (0, 1):
                    f.material_index = 1
                else:
                    f.material_index = 0

    for sign in (1.0, -1.0):
        build_side_section(front_stations, sign, mode="full")
        build_side_section(rocker_stations, sign, mode="rocker")
        build_side_section(rear_door_stations, sign, mode="rear_door")
        build_side_section(rear_quarter_stations, sign, mode="full")

    # Rear door handles (body color matching reference side view)
    for sign in (1.0, -1.0):
        hp = body_profile_at_y(1.06)
        h_box = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.022, 0.135, 0.028), verts=h_box["verts"])
        bmesh.ops.translate(
            bm,
            vec=(sign * (hp["hw_shoulder"] + 0.004), 1.06, hp["z_shoulder"] - 0.036),
            verts=h_box["verts"],
        )

    # Center Nose Header & Cowl
    def build_center_deck(y_rows):
        grid = []
        for y_row in y_rows:
            grid.append([bm.verts.new(Vector((x, y, z))) for x, y, z in y_row])
        for i in range(len(grid) - 1):
            for j in range(len(CENTER_DECK_X) - 1):
                f = bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
                f.material_index = 0

    nose_header_rows = []
    for t_row in (0.0, 1.0):
        row = []
        for x in CENTER_DECK_X:
            yf = nose_sweep_y(x) + 0.048
            y = yf * (1.0 - t_row) + (-1.92) * t_row
            row.append((x, y, deck_z_at(x, y)))
        nose_header_rows.append(row)
    build_center_deck(nose_header_rows)

    # Sloped Smooth Nose Brow curving forward-down into upper grille (rounded European hatch nose!)
    brow_x = [-p_n["hw_shoulder"], -p_n["hw_crown"], -0.58, -0.32, 0.0, 0.32, 0.58, p_n["hw_crown"], p_n["hw_shoulder"]]
    brow_rows = []
    for row_idx, (dy_fwd, dz_drop) in enumerate([(0.048, 0.0), (0.022, -0.042), (0.012, -0.095)]):
        row = []
        for x in brow_x:
            yb = nose_sweep_y(x)
            if abs(x) <= 0.58:
                zb = deck_z_at(x, yb)
            elif abs(x) <= p_n["hw_crown"] + 0.005:
                zb = p_n["z_crown_edge"]
            else:
                zb = p_n["z_shoulder"]
            if row_idx == 2 and abs(x) <= 0.40:
                zz = 0.625
            elif row_idx == 2 and abs(x) <= 0.68:
                zz = 0.665
            else:
                zz = zb + dz_drop
            row.append(bm.verts.new(Vector((x, yb + dy_fwd, zz))))
        brow_rows.append(row)
    for i in range(len(brow_rows) - 1):
        for j in range(len(brow_x) - 1):
            f = bm.faces.new((brow_rows[i][j], brow_rows[i + 1][j], brow_rows[i + 1][j + 1], brow_rows[i][j + 1]))
            f.material_index = 0

    # Front bumper painted cheeks wrapping neatly around hexagonal grille & corner air curtains
    for sign in (1.0, -1.0):
        y_sh = nose_sweep_y(p_n["hw_shoulder"])
        y_md = nose_sweep_y(p_n["hw_mid"])
        y_sl = nose_sweep_y(p_n["hw_sill"])
        ch_up = [
            bm.verts.new(Vector((sign * p_n["hw_shoulder"], y_sh, p_n["z_shoulder"]))),
            bm.verts.new(Vector((sign * p_n["hw_mid"], y_md, p_n["z_mid"]))),
            bm.verts.new(Vector((sign * 0.66, nose_sweep_y(0.66) + 0.010, 0.49))),
            bm.verts.new(Vector((sign * 0.68, nose_sweep_y(0.68) + 0.012, 0.645))),
            bm.verts.new(Vector((sign * p_n["hw_shoulder"], y_sh + 0.012, p_n["z_shoulder"] - 0.095))),
        ]
        f_cu = bm.faces.new(ch_up if sign > 0 else list(reversed(ch_up)))
        f_cu.material_index = 0

        # Painted horizontal bumper bridge between headlight & air curtain
        bridge = [
            bm.verts.new(Vector((sign * 0.42, nose_sweep_y(0.42) + 0.012, 0.625))),
            bm.verts.new(Vector((sign * 0.68, nose_sweep_y(0.68) + 0.012, 0.645))),
            bm.verts.new(Vector((sign * 0.68, nose_sweep_y(0.68) + 0.012, 0.535))),
            bm.verts.new(Vector((sign * 0.44, nose_sweep_y(0.44) + 0.012, 0.515))),
        ]
        f_br = bm.faces.new(bridge if sign > 0 else list(reversed(bridge)))
        f_br.material_index = 0

        ch_lo = [
            bm.verts.new(Vector((sign * p_n["hw_mid"], y_md, p_n["z_mid"]))),
            bm.verts.new(Vector((sign * p_n["hw_sill"], y_sl, p_n["z_sill"]))),
            bm.verts.new(Vector((sign * 0.72, nose_sweep_y(0.72) + 0.018, 0.245))),
            bm.verts.new(Vector((sign * 0.70, nose_sweep_y(0.70) + 0.012, 0.340))),
            bm.verts.new(Vector((sign * 0.66, nose_sweep_y(0.66) + 0.010, 0.49))),
        ]
        f_cl = bm.faces.new(ch_lo if sign > 0 else list(reversed(ch_lo)))
        f_cl.material_index = 0

    # Cowl panel widened to A-pillar corners (zero corner gap!)
    cowl_xs = [-0.675, -0.58, -0.32, 0.0, 0.32, 0.58, 0.675]
    cowl_grid = [
        [bm.verts.new(Vector((x, y, deck_z_at(min(0.58, abs(x)), y) - (0.012 if abs(x) > 0.60 else 0.0)))) for x in cowl_xs]
        for y in (-0.72, -0.58)
    ]
    for j in range(len(cowl_xs) - 1):
        f = bm.faces.new((cowl_grid[0][j], cowl_grid[1][j], cowl_grid[1][j + 1], cowl_grid[0][j + 1]))
        f.material_index = 0

    # Rear Hatch Tailgate + Clean Performance-Blue Bumper (diffuser sits below z=0.39!)
    tg_xs = [-0.545, -0.38, -0.20, 0.20, 0.38, 0.545]
    tg_mid_xs = [-p_tail["hw_crown"], -0.58, -0.20, 0.20, 0.58, p_tail["hw_crown"]]
    tg_bot_xs = [-p_tail["hw_sill"], -0.56, -0.20, 0.20, 0.56, p_tail["hw_sill"]]

    v_glass_bot = [bm.verts.new(Vector((x, 1.885 + 0.030 * (1.0 - (abs(x) / 0.545) ** 2), 1.012))) for x in tg_xs]
    v_tail_crest = [bm.verts.new(Vector((x, tail_sweep_y(x) - 0.015, 0.875))) for x in tg_mid_xs]
    v_tail_step = [bm.verts.new(Vector((x, tail_sweep_y(x) + 0.004, 0.655))) for x in tg_mid_xs]
    v_bump_shelf = [bm.verts.new(Vector((x, tail_sweep_y(x) + 0.016, 0.555))) for x in tg_mid_xs]
    v_bump_low = [bm.verts.new(Vector((x, tail_sweep_y(x) - 0.020, 0.385))) for x in tg_bot_xs]

    for j in range(len(tg_xs) - 1):
        f0 = bm.faces.new((v_glass_bot[j], v_tail_crest[j], v_tail_crest[j + 1], v_glass_bot[j + 1]))
        f0.material_index = 0
        f1 = bm.faces.new((v_tail_crest[j], v_tail_step[j], v_tail_step[j + 1], v_tail_crest[j + 1]))
        f1.material_index = 0
        f2 = bm.faces.new((v_tail_step[j], v_bump_shelf[j], v_bump_shelf[j + 1], v_tail_step[j + 1]))
        f2.material_index = 0
        f3 = bm.faces.new((v_bump_shelf[j], v_bump_low[j], v_bump_low[j + 1], v_bump_shelf[j + 1]))
        f3.material_index = 0

    # Smooth flush rear quarter corners + sealed D-pillar base shoulder
    for sign in (1.0, -1.0):
        yc_cr = tail_sweep_y(p_tail["hw_crown"])
        yc_sh = tail_sweep_y(p_tail["hw_shoulder"])
        yc_md = tail_sweep_y(p_tail["hw_mid"])
        yc_sl = tail_sweep_y(p_tail["hw_sill"])

        p198 = body_profile_at_y(1.98)
        v_cr198 = bm.verts.new(Vector((sign * p198["hw_crown"], 1.98, p198["z_crown_edge"])))
        v_cr = bm.verts.new(Vector((sign * p_tail["hw_crown"], yc_cr, p_tail["z_crown_edge"])))
        v_sh = bm.verts.new(Vector((sign * p_tail["hw_shoulder"], yc_sh, p_tail["z_shoulder"])))
        v_md = bm.verts.new(Vector((sign * p_tail["hw_mid"], yc_md, p_tail["z_mid"])))
        v_sl = bm.verts.new(Vector((sign * p_tail["hw_sill"], yc_sl, p_tail["z_sill"])))
        v_gl_out = v_glass_bot[-1] if sign > 0 else v_glass_bot[0]
        v_tc_out = v_tail_crest[-1] if sign > 0 else v_tail_crest[0]
        v_ts_out = v_tail_step[-1] if sign > 0 else v_tail_step[0]
        v_bs_out = v_bump_shelf[-1] if sign > 0 else v_bump_shelf[0]
        v_bl_out = v_bump_low[-1] if sign > 0 else v_bump_low[0]

        bm.faces.new((v_cr198, v_gl_out, v_cr) if sign < 0 else (v_cr, v_gl_out, v_cr198))
        bm.faces.new((v_cr, v_gl_out, v_tc_out) if sign < 0 else (v_tc_out, v_gl_out, v_cr))
        bm.faces.new((v_cr, v_tc_out, v_ts_out, v_sh) if sign < 0 else (v_sh, v_ts_out, v_tc_out, v_cr))
        bm.faces.new((v_sh, v_ts_out, v_bs_out, v_md) if sign < 0 else (v_md, v_bs_out, v_ts_out, v_sh))
        bm.faces.new((v_md, v_bs_out, v_bl_out, v_sl) if sign < 0 else (v_sl, v_bl_out, v_bs_out, v_md))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh(
        "CarBody_Main",
        bm,
        [mats["paint"], mats["trim_dark"]],
        parent=body_group,
        smooth_angle_deg=32,
    )

    # -----------------------------------------------------------------------
    # Articulated Front Doors (Door_FL_Pivot & Door_FR_Pivot) w/ Black Mirrors
    # -----------------------------------------------------------------------
    door_y = [-0.58, -0.26, 0.04, 0.335]
    for side_name, sign in [("Door_FL", 1.0), ("Door_FR", -1.0)]:
        hinge = Vector((sign * 0.855, -0.578, 0.56))
        door_pivot = create_empty(side_name + "_Pivot", hinge, body_group)

        dbm = bmesh.new()
        dgrid = []
        for y in door_y:
            p = body_profile_at_y(y)
            z_mid = min(p["z_shoulder"] - 0.06, max(0.32, p["z_mid"]))
            pts = [
                Vector((sign * (p["hw_sill"] + 0.022), y, 0.285)) - hinge,
                Vector((sign * p["hw_mid"], y, z_mid)) - hinge,
                Vector((sign * p["hw_shoulder"], y, p["z_shoulder"])) - hinge,
                Vector((sign * p["hw_crown"], y, p["z_crown_edge"])) - hinge,
                Vector((sign * (p["hw_crown"] - 0.060), y, p["z_belt"] - 0.01)) - hinge,
                Vector((sign * (p["hw_sill"] - 0.060), y, 0.295)) - hinge,
            ]
            dgrid.append([dbm.verts.new(pt) for pt in pts])

        for i in range(len(dgrid) - 1):
            for j in range(len(dgrid[i]) - 1):
                v1, v2 = dgrid[i][j], dgrid[i][j + 1]
                v3, v4 = dgrid[i + 1][j + 1], dgrid[i + 1][j]
                f = dbm.faces.new((v1, v2, v3, v4) if sign > 0 else (v4, v3, v2, v1))
                f.material_index = 1 if j >= 4 else 0

        for end_idx, flip in [(0, sign < 0), (-1, sign > 0)]:
            row = dgrid[end_idx]
            f = dbm.faces.new(row if flip else list(reversed(row)))
            f.material_index = 1

        bmesh.ops.recalc_face_normals(dbm, faces=dbm.faces)
        link_mesh(side_name + "_Panel", dbm, [mats["paint"], mats["interior"]], parent=door_pivot, smooth_angle_deg=32)

        hbm = bmesh.new()
        bmesh.ops.create_cube(hbm, size=1.0)
        bmesh.ops.scale(hbm, vec=(0.022, 0.135, 0.028), verts=hbm.verts)
        hp = body_profile_at_y(0.18)
        hloc = Vector((sign * (hp["hw_shoulder"] + 0.004), 0.18, hp["z_shoulder"] - 0.036)) - hinge
        link_mesh(side_name + "_Handle", hbm, mats["paint"], parent=door_pivot, location=hloc)

        # Front Door Glass (follows curved A-pillar down cleanly)
        gbm = bmesh.new()
        win_pts = [
            Vector((sign * 0.720, -0.56, 0.910)) - hinge,
            Vector((sign * 0.740, 0.33, 0.945)) - hinge,
            Vector((sign * 0.590, 0.33, 1.382)) - hinge,
            Vector((sign * 0.590, -0.14, 1.368)) - hinge,
        ]
        gv = [gbm.verts.new(pt) for pt in win_pts]
        gbm.faces.new(gv if sign > 0 else list(reversed(gv)))
        bmesh.ops.recalc_face_normals(gbm, faces=gbm.faces)
        link_mesh(side_name + "_Glass", gbm, mats["glass"], parent=door_pivot)

        # Gloss-Black Sport Wing Mirror Cap & Stem
        mbm = bmesh.new()
        m_cap = bmesh.ops.create_cone(mbm, cap_ends=True, segments=8, radius1=0.052, radius2=0.028, depth=0.142)
        bmesh.ops.rotate(mbm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=m_cap["verts"])
        bmesh.ops.scale(mbm, vec=(1.40, 1.0, 0.72), verts=m_cap["verts"])
        mloc = Vector((sign * 0.905, -0.42, 0.980)) - hinge
        link_mesh(side_name + "_Mirror", mbm, mats["trim_dark"], parent=door_pivot, location=mloc, smooth_angle_deg=32)

        sbm = bmesh.new()
        bmesh.ops.create_cube(sbm, size=1.0)
        bmesh.ops.scale(sbm, vec=(0.024, 0.048, 0.055), verts=sbm.verts)
        sloc = Vector((sign * 0.855, -0.42, 0.945)) - hinge
        link_mesh(side_name + "_MirrorStem", sbm, mats["trim_dark"], parent=door_pivot, location=sloc)

    # -----------------------------------------------------------------------
    # Articulated Sloped Hood (HoodPivot -> Hood_Panel)
    # -----------------------------------------------------------------------
    hood_hinge = Vector((0.0, -0.72, 0.942))
    hood_pivot = create_empty("HoodPivot", hood_hinge, body_group)

    hood_x = [-0.58, -0.38, -0.18, 0.0, 0.18, 0.38, 0.58]
    hood_y = [-1.92, -1.62, -1.32, -1.00, -0.72]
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
            hbm.faces.new((hgrid[i][j], hgrid[i + 1][j], hgrid[i + 1][j + 1], hgrid[i][j + 1]))
    bmesh.ops.recalc_face_normals(hbm, faces=hbm.faces)
    hood_mesh = link_mesh("Hood_Panel", hbm, mats["paint"], parent=hood_pivot, smooth_angle_deg=32)
    sol = hood_mesh.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol.thickness = 0.012
    sol.offset = -1.0

    # Front windshield wipers / cowl vents
    cv_bm = bmesh.new()
    for cx in (-0.30, 0.30):
        res = bmesh.ops.create_cube(cv_bm, size=1.0)
        bmesh.ops.scale(cv_bm, vec=(0.42, 0.042, 0.012), verts=res["verts"])
        bmesh.ops.translate(cv_bm, vec=(cx, -0.68, 0.942), verts=res["verts"])
    link_mesh("Cowl_WiperVents", cv_bm, mats["trim_dark"], parent=body_group)

    # -----------------------------------------------------------------------
    # 5-Door Hatchback Roof, SLIM A-Pillars, Smooth C/D-Pillars & All Glass
    # -----------------------------------------------------------------------
    rbm = bmesh.new()
    roof_rows_cfg = [
        (-0.14, 0.585, 1.398, 1.368),
        (0.32, 0.590, 1.430, 1.390),
        (0.86, 0.582, 1.418, 1.375),
        (1.42, 0.558, 1.375, 1.335),
    ]
    # Include slim A-pillar inner edge column (±0.525) so A-pillars stay realistic ~5.5cm wide!
    xs_u = [-1.0, -0.90, -0.45, 0.0, 0.45, 0.90, 1.0]
    rgrid = []
    for i_s, (y, x_edge, zc, ze) in enumerate(roof_rows_cfg):
        row = []
        for u in xs_u:
            x = u * x_edge
            y_adj = y - (0.03 * (1.0 - u * u) if i_s == 0 else 0.0)
            z = zc - (zc - ze) * (u * u)
            row.append(rbm.verts.new(Vector((x, y_adj, z))))
        rgrid.append(row)

    for i in range(len(rgrid) - 1):
        for j in range(len(xs_u) - 1):
            rbm.faces.new((rgrid[i][j], rgrid[i + 1][j], rgrid[i + 1][j + 1], rgrid[i][j + 1]))

    # Slim A-Pillars & Sleek Curved Rear C/D-Pillars matching side view silhouette
    for sign in (1.0, -1.0):
        # Slim ~5.5cm A-pillar
        v_top_out = rgrid[0][-1] if sign > 0 else rgrid[0][0]
        v_top_in = rgrid[0][-2] if sign > 0 else rgrid[0][1]
        v_cowl_out = rbm.verts.new(Vector((sign * 0.720, -0.68, 0.922)))
        v_cowl_in = rbm.verts.new(Vector((sign * 0.665, -0.68, 0.928)))
        rbm.faces.new(
            (v_cowl_out, v_cowl_in, v_top_in, v_top_out)
            if sign > 0
            else (v_top_out, v_top_in, v_cowl_in, v_cowl_out)
        )

        # Sleek curved D-pillar behind quarter glass sealed watertight to rear quarter crown
        p_146 = body_profile_at_y(1.46)
        p_198 = body_profile_at_y(1.98)
        v_roof_86 = rgrid[2][-1] if sign > 0 else rgrid[2][0]
        v_roof_142 = rgrid[3][-1] if sign > 0 else rgrid[3][0]
        v_q_corner = rbm.verts.new(Vector((sign * (p_146["hw_crown"] - 0.018), 1.46, p_146["z_crown_edge"])))
        v_d_bot_out = rbm.verts.new(Vector((sign * p_198["hw_crown"], 1.98, p_198["z_crown_edge"])))
        v_d_bot_in = rbm.verts.new(Vector((sign * 0.545, 1.885, 1.012)))

        v_upper_arch = rbm.verts.new(Vector((sign * 0.615, 1.18, 1.295)))
        rbm.faces.new(
            (v_roof_86, v_upper_arch, v_roof_142)
            if sign > 0
            else (v_roof_142, v_upper_arch, v_roof_86)
        )
        rbm.faces.new(
            (v_roof_142, v_upper_arch, v_q_corner, v_d_bot_out)
            if sign > 0
            else (v_d_bot_out, v_q_corner, v_upper_arch, v_roof_142)
        )
        rbm.faces.new(
            (v_roof_142, v_d_bot_out, v_d_bot_in)
            if sign > 0
            else (v_d_bot_in, v_d_bot_out, v_roof_142)
        )

    bmesh.ops.recalc_face_normals(rbm, faces=rbm.faces)
    roof_obj = link_mesh("Roof_And_Pillars", rbm, mats["paint"], parent=body_group, smooth_angle_deg=30)
    sol_r = roof_obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    sol_r.thickness = 0.016
    sol_r.offset = -1.0

    # Gloss-Black Roof Shark-Fin Antenna
    ant_bm = bmesh.new()
    fin = [
        Vector((-0.022, 1.14, 1.385)),
        Vector((0.022, 1.14, 1.385)),
        Vector((0.022, 1.32, 1.368)),
        Vector((-0.022, 1.32, 1.368)),
        Vector((-0.007, 1.30, 1.455)),
        Vector((0.007, 1.30, 1.455)),
    ]
    av = [ant_bm.verts.new(v) for v in fin]
    ant_bm.faces.new((av[0], av[1], av[5], av[4]))
    ant_bm.faces.new((av[1], av[2], av[5]))
    ant_bm.faces.new((av[0], av[4], av[3]))
    ant_bm.faces.new((av[2], av[3], av[4], av[5]))
    bmesh.ops.recalc_face_normals(ant_bm, faces=ant_bm.faces)
    link_mesh("Roof_SharkFinAntenna", ant_bm, mats["trim_dark"], parent=body_group)

    # Full-Width Windshield + Curved 5-Door Greenhouse Glass + Hatch Rear Glass
    wg_bm = bmesh.new()
    ws_bot = [
        wg_bm.verts.new(Vector((-0.665, -0.68, 0.930))),
        wg_bm.verts.new(Vector((0.0, -0.71, 0.942))),
        wg_bm.verts.new(Vector((0.665, -0.68, 0.930))),
    ]
    ws_top = [
        wg_bm.verts.new(Vector((-0.526, -0.14, 1.372))),
        wg_bm.verts.new(Vector((0.0, -0.17, 1.396))),
        wg_bm.verts.new(Vector((0.526, -0.14, 1.372))),
    ]
    wg_bm.faces.new((ws_bot[0], ws_bot[1], ws_top[1], ws_top[0]))
    wg_bm.faces.new((ws_bot[1], ws_bot[2], ws_top[2], ws_top[1]))

    # Rear hatch sloped glass
    hg_top = [
        wg_bm.verts.new(Vector((-0.545, 1.425, 1.335))),
        wg_bm.verts.new(Vector((0.0, 1.425, 1.375))),
        wg_bm.verts.new(Vector((0.545, 1.425, 1.335))),
    ]
    hg_bot = [
        wg_bm.verts.new(Vector((-0.545, 1.885, 1.012))),
        wg_bm.verts.new(Vector((0.0, 1.915, 1.012))),
        wg_bm.verts.new(Vector((0.545, 1.885, 1.012))),
    ]
    wg_bm.faces.new((hg_top[0], hg_top[1], hg_bot[1], hg_bot[0]))
    wg_bm.faces.new((hg_top[1], hg_top[2], hg_bot[2], hg_bot[1]))

    # Side rear door glass + curved C-pillar quarter glass (flush to beltline!)
    for sign in (1.0, -1.0):
        p_090 = body_profile_at_y(0.90)
        p_146 = body_profile_at_y(1.46)
        rd_g = [
            wg_bm.verts.new(Vector((sign * 0.740, 0.34, 0.946))),
            wg_bm.verts.new(Vector((sign * (p_090["hw_crown"] - 0.045), 0.92, p_090["z_crown_edge"] + 0.008))),
            wg_bm.verts.new(Vector((sign * (p_146["hw_crown"] - 0.020), 1.46, p_146["z_crown_edge"] + 0.006))),
            wg_bm.verts.new(Vector((sign * 0.612, 1.18, 1.292))),
            wg_bm.verts.new(Vector((sign * 0.585, 0.86, 1.375))),
            wg_bm.verts.new(Vector((sign * 0.590, 0.34, 1.388))),
        ]
        wg_bm.faces.new(rd_g if sign > 0 else list(reversed(rd_g)))

    bmesh.ops.recalc_face_normals(wg_bm, faces=wg_bm.faces)
    link_mesh("Windshield_And_Glass", wg_bm, mats["glass"], parent=body_group, smooth_angle_deg=30)

    # Rear hatch wiper blade
    rw_bm = bmesh.new()
    res_w = bmesh.ops.create_cube(rw_bm, size=1.0)
    bmesh.ops.scale(rw_bm, vec=(0.24, 0.015, 0.016), verts=res_w["verts"])
    bmesh.ops.rotate(rw_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-6), 3, "Y"), verts=res_w["verts"])
    bmesh.ops.translate(rw_bm, vec=(-0.10, 1.915, 1.032), verts=res_w["verts"])
    link_mesh("RearHatch_Wiper", rw_bm, mats["trim_dark"], parent=body_group)

    # Gloss-Black Window Frames, B-Pillar & C-Pillar Blackout Divider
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
                tbm.verts.new(p0 + (quat @ Vector((radius * math.cos(2 * math.pi * k / segs), radius * math.sin(2 * math.pi * k / segs), 0))))
                for k in range(segs)
            ]
            r1 = [
                tbm.verts.new(p1 + (quat @ Vector((radius * math.cos(2 * math.pi * k / segs), radius * math.sin(2 * math.pi * k / segs), 0))))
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
            (-0.665, -0.68, 0.930),
            (-0.526, -0.14, 1.372),
            (0.0, -0.17, 1.396),
            (0.526, -0.14, 1.372),
            (0.665, -0.68, 0.930),
        ],
        radius=0.010,
    )

    for s_name, sign in [("L", 1.0), ("R", -1.0)]:
        p_090 = body_profile_at_y(0.90)
        p_146 = body_profile_at_y(1.46)
        add_trim_tube(
            f"Trim_WindowFrame_{s_name}",
            [
                (sign * 0.720, -0.56, 0.912),
                (sign * 0.590, -0.14, 1.370),
                (sign * 0.590, 0.34, 1.388),
                (sign * 0.585, 0.86, 1.375),
                (sign * 0.612, 1.18, 1.292),
                (sign * (p_146["hw_crown"] - 0.018), 1.46, p_146["z_crown_edge"] + 0.006),
                (sign * (p_090["hw_crown"] - 0.042), 0.92, p_090["z_crown_edge"] + 0.008),
                (sign * 0.742, 0.34, 0.946),
                (sign * 0.720, -0.56, 0.912),
            ],
            radius=0.012,
        )
        # Wide gloss-black B-pillar
        bp_bm = bmesh.new()
        bmesh.ops.create_cube(bp_bm, size=1.0)
        bmesh.ops.scale(bp_bm, vec=(0.022, 0.088, 0.455), verts=bp_bm.verts)
        bmesh.ops.rotate(bp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -18), 3, "Y"), verts=bp_bm.verts)
        bmesh.ops.translate(bp_bm, vec=(sign * 0.668, 0.338, 1.168), verts=bp_bm.verts)
        link_mesh(f"Trim_BPillar_{s_name}", bp_bm, mats["trim_dark"], parent=body_group)

        # Slim black rear door quarter divider bar
        cp_bm = bmesh.new()
        bmesh.ops.create_cube(cp_bm, size=1.0)
        bmesh.ops.scale(cp_bm, vec=(0.020, 0.036, 0.340), verts=cp_bm.verts)
        bmesh.ops.rotate(cp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -18), 3, "Y"), verts=cp_bm.verts)
        bmesh.ops.rotate(cp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-16), 3, "X"), verts=cp_bm.verts)
        bmesh.ops.translate(cp_bm, vec=(sign * 0.660, 1.13, 1.145), verts=cp_bm.verts)
        link_mesh(f"Trim_CPillarDivider_{s_name}", cp_bm, mats["trim_dark"], parent=body_group)

    # -----------------------------------------------------------------------
    # Sleek Integrated Gloss-Black Roof Hatch Spoiler Wing + Red 3rd Brake Light
    # -----------------------------------------------------------------------
    sp_bm = bmesh.new()
    sp_xs = [-0.57, -0.44, 0.0, 0.44, 0.57]
    sp_rings = []
    for x in sp_xs:
        u = abs(x) / 0.57
        y_lead = 1.40 + 0.03 * u * u
        y_trail = 1.72 - 0.03 * u * u
        z_lead = 1.378 - 0.036 * u * u
        z_trail = 1.398 - 0.030 * u * u
        prof = [
            (y_lead, z_lead - 0.018),
            (y_lead, z_lead + 0.012),
            (y_trail, z_trail + 0.012),
            (y_trail + 0.020, z_trail - 0.008),
            (y_trail - 0.035, z_trail - 0.024),
        ]
        sp_rings.append([sp_bm.verts.new(Vector((x, py, pz))) for py, pz in prof])
    p_cnt = 5
    for i in range(len(sp_rings) - 1):
        for j in range(p_cnt):
            jn = (j + 1) % p_cnt
            sp_bm.faces.new((sp_rings[i][j], sp_rings[i + 1][j], sp_rings[i + 1][jn], sp_rings[i][jn]))
    for j in range(1, p_cnt - 1):
        sp_bm.faces.new((sp_rings[0][0], sp_rings[0][j + 1], sp_rings[0][j]))
        sp_bm.faces.new((sp_rings[-1][0], sp_rings[-1][j], sp_rings[-1][j + 1]))

    # Slim flush black side winglets hugging rear hatch glass frame
    for sign in (1.0, -1.0):
        v_top_f = sp_bm.verts.new(Vector((sign * 0.568, 1.43, 1.335)))
        v_top_r = sp_bm.verts.new(Vector((sign * 0.568, 1.69, 1.355)))
        v_bot_f = sp_bm.verts.new(Vector((sign * 0.555, 1.78, 1.10)))
        v_bot_r = sp_bm.verts.new(Vector((sign * 0.578, 1.76, 1.12)))
        sp_bm.faces.new((v_top_f, v_top_r, v_bot_r, v_bot_f) if sign > 0 else (v_bot_f, v_bot_r, v_top_r, v_top_f))

    bmesh.ops.recalc_face_normals(sp_bm, faces=sp_bm.faces)
    link_mesh("RearSpoiler_Wing", sp_bm, mats["trim_dark"], parent=body_group, smooth_angle_deg=30)

    brk3_bm = bmesh.new()
    res3 = bmesh.ops.create_cube(brk3_bm, size=1.0)
    bmesh.ops.scale(brk3_bm, vec=(0.14, 0.028, 0.022), verts=res3["verts"])
    bmesh.ops.translate(brk3_bm, vec=(0.0, 1.728, 1.388), verts=res3["verts"])
    link_mesh("RearSpoiler_ThirdBrake", brk3_bm, mats["accent_red"], parent=body_group)

    # -----------------------------------------------------------------------
    # Signature Cascading Hexagonal Front Grille, Emblem, Air Curtains,
    # Flush Swept LED Headlights, & Lower Red-Accented Front Splitter
    # -----------------------------------------------------------------------
    gr_bm = bmesh.new()
    hex_pts = [
        (-0.36, 0.618),
        (0.36, 0.618),
        (0.42, 0.495),
        (0.32, 0.325),
        (-0.32, 0.325),
        (-0.42, 0.495),
    ]
    g_verts = [gr_bm.verts.new(Vector((px, nose_sweep_y(px) + 0.032, pz))) for px, pz in hex_pts]
    gr_bm.faces.new(list(reversed(g_verts)))

    pbar = bmesh.ops.create_cube(gr_bm, size=1.0)
    bmesh.ops.scale(gr_bm, vec=(0.74, 0.042, 0.052), verts=pbar["verts"])
    bmesh.ops.translate(gr_bm, vec=(0.0, nose_sweep_y(0.0) + 0.014, 0.440), verts=pbar["verts"])

    for gz in (0.368, 0.398, 0.490, 0.530, 0.570):
        sl = bmesh.ops.create_cube(gr_bm, size=1.0)
        bmesh.ops.scale(gr_bm, vec=(0.64, 0.024, 0.011), verts=sl["verts"])
        bmesh.ops.translate(gr_bm, vec=(0.0, nose_sweep_y(0.0) + 0.024, gz), verts=sl["verts"])

    bmesh.ops.recalc_face_normals(gr_bm, faces=gr_bm.faces)
    link_mesh("FrontGrille_Backing", gr_bm, mats["trim_dark"], parent=body_group)

    add_trim_tube(
        "Trim_GrilleBezel",
        [(px, nose_sweep_y(px) + 0.010, pz) for px, pz in [*hex_pts, hex_pts[0]]],
        radius=0.015,
        mat=mats["trim_dark"],
    )

    emb_bm = bmesh.new()
    ec = bmesh.ops.create_cone(emb_bm, cap_ends=True, segments=14, radius1=0.062, radius2=0.062, depth=0.015)
    bmesh.ops.rotate(emb_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=ec["verts"])
    bmesh.ops.scale(emb_bm, vec=(1.35, 1.0, 0.68), verts=ec["verts"])
    bmesh.ops.translate(emb_bm, vec=(0.0, nose_sweep_y(0.0) + 0.010, 0.548), verts=ec["verts"])
    link_mesh("FrontGrille_Emblem", emb_bm, mats["chrome"], parent=body_group, smooth_angle_deg=34)

    # Flush Swept-Back Angular LED Headlights + Vertical Air Curtains
    hl_bez_bm = bmesh.new()
    hl_lamp_bm = bmesh.new()
    for sign in (1.0, -1.0):
        # Swept-back dark housing flush with nose brow & fender shoulder
        pts_h = [
            Vector((sign * 0.39, nose_sweep_y(0.39) + 0.012, 0.618)),
            Vector((sign * 0.67, nose_sweep_y(0.67) + 0.012, 0.645)),
            Vector((sign * 0.72, nose_sweep_y(0.72) + 0.135, 0.708)),
            Vector((sign * 0.42, nose_sweep_y(0.42) + 0.045, 0.668)),
        ]
        hv = [hl_bez_bm.verts.new(v) for v in pts_h]
        hl_bez_bm.faces.new(hv if sign < 0 else list(reversed(hv)))

        # Dual crisp projector lenses + sleek LED eyebrow inside headlight
        for px, py_off, pz in [(0.47, 0.026, 0.644), (0.58, 0.056, 0.664)]:
            pr = bmesh.ops.create_cone(hl_lamp_bm, cap_ends=True, segments=10, radius1=0.022, radius2=0.020, depth=0.016)
            bmesh.ops.rotate(hl_lamp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=pr["verts"])
            bmesh.ops.translate(hl_lamp_bm, vec=(sign * px, nose_sweep_y(px) + py_off, pz), verts=pr["verts"])

        drl = bmesh.ops.create_cube(hl_lamp_bm, size=1.0)
        bmesh.ops.scale(hl_lamp_bm, vec=(0.20, 0.014, 0.011), verts=drl["verts"])
        bmesh.ops.rotate(hl_lamp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -18), 3, "Z"), verts=drl["verts"])
        bmesh.ops.rotate(hl_lamp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * 10), 3, "Y"), verts=drl["verts"])
        bmesh.ops.translate(hl_lamp_bm, vec=(sign * 0.53, nose_sweep_y(0.53) + 0.036, 0.630), verts=drl["verts"])

        # Vertical air curtain intake + slim horizontal bumper DRL blade
        ac_v = [
            hl_bez_bm.verts.new(Vector((sign * 0.46, nose_sweep_y(0.46) + 0.015, 0.505))),
            hl_bez_bm.verts.new(Vector((sign * 0.66, nose_sweep_y(0.66) + 0.020, 0.520))),
            hl_bez_bm.verts.new(Vector((sign * 0.69, nose_sweep_y(0.69) + 0.022, 0.340))),
            hl_bez_bm.verts.new(Vector((sign * 0.44, nose_sweep_y(0.44) + 0.018, 0.340))),
        ]
        hl_bez_bm.faces.new(ac_v if sign < 0 else list(reversed(ac_v)))

        ac_drl = bmesh.ops.create_cube(hl_lamp_bm, size=1.0)
        bmesh.ops.scale(hl_lamp_bm, vec=(0.15, 0.014, 0.011), verts=ac_drl["verts"])
        bmesh.ops.translate(hl_lamp_bm, vec=(sign * 0.56, nose_sweep_y(0.56) + 0.012, 0.455), verts=ac_drl["verts"])

    bmesh.ops.recalc_face_normals(hl_bez_bm, faces=hl_bez_bm.faces)
    bmesh.ops.recalc_face_normals(hl_lamp_bm, faces=hl_lamp_bm.faces)
    link_mesh("Headlight_Bezels", hl_bez_bm, mats["trim_dark"], parent=body_group)
    link_mesh("HeadlightLamps", hl_lamp_bm, mats["headlight_lamp"], parent=body_group)

    # Lower intake + Gloss-Black Splitter + Sport Red Lip
    fb_bm = bmesh.new()
    vi0 = fb_bm.verts.new(Vector((-0.42, nose_sweep_y(0.42) + 0.028, 0.330)))
    vi1 = fb_bm.verts.new(Vector((0.42, nose_sweep_y(0.42) + 0.028, 0.330)))
    vi2 = fb_bm.verts.new(Vector((0.46, nose_sweep_y(0.46) + 0.030, 0.235)))
    vi3 = fb_bm.verts.new(Vector((-0.46, nose_sweep_y(0.46) + 0.030, 0.235)))
    fb_bm.faces.new((vi0, vi3, vi2, vi1))
    bmesh.ops.recalc_face_normals(fb_bm, faces=fb_bm.faces)
    link_mesh("FrontBumper_Fascia", fb_bm, mats["trim_dark"], parent=body_group)

    sp_lip_bm = bmesh.new()
    spl_xs = [-0.74, -0.56, -0.32, 0.0, 0.32, 0.56, 0.74]
    spl_prof = [(0.10, 0.205), (-0.026, 0.208), (-0.030, 0.232), (0.10, 0.242)]
    spl_grid = []
    for x in spl_xs:
        yc = nose_sweep_y(x) + 0.004
        spl_grid.append([sp_lip_bm.verts.new(Vector((x, yc + dy, dz))) for dy, dz in spl_prof])
    for i in range(len(spl_grid) - 1):
        for j in range(len(spl_prof)):
            jn = (j + 1) % len(spl_prof)
            f = sp_lip_bm.faces.new((spl_grid[i][j], spl_grid[i][jn], spl_grid[i + 1][jn], spl_grid[i + 1][j]))
            f.material_index = 1 if j == 1 else 0
    sp_lip_bm.faces.new(list(reversed(spl_grid[0])))
    sp_lip_bm.faces.new(spl_grid[-1])
    bmesh.ops.recalc_face_normals(sp_lip_bm, faces=sp_lip_bm.faces)
    link_mesh("FrontSplitter_Lip", sp_lip_bm, [mats["trim_dark"], mats["accent_red"]], parent=body_group, smooth_angle_deg=30)

    # -----------------------------------------------------------------------
    # Rear Diffuser Valance w/ Sport Red Pinstripe + Twin Round Chrome Exhausts + Plate
    # -----------------------------------------------------------------------
    diff_bm = bmesh.new()
    d_xs = [-0.68, -0.56, -0.22, 0.22, 0.56, 0.68]
    d_prof = [(-0.20, 0.208), (-0.015, 0.208), (0.010, 0.335), (-0.010, 0.388), (-0.20, 0.388)]
    dgrid = []
    for x in d_xs:
        yc = tail_sweep_y(x) - 0.018
        dgrid.append([diff_bm.verts.new(Vector((x, yc + dy, dz))) for dy, dz in d_prof])
    for i in range(len(dgrid) - 1):
        for j in range(len(d_prof)):
            jn = (j + 1) % len(d_prof)
            diff_bm.faces.new((dgrid[i][j], dgrid[i][jn], dgrid[i + 1][jn], dgrid[i + 1][j]))
    diff_bm.faces.new(list(reversed(dgrid[0])))
    diff_bm.faces.new(dgrid[-1])

    for sx in (-0.24, -0.08, 0.08, 0.24):
        fin = bmesh.ops.create_cube(diff_bm, size=1.0)
        bmesh.ops.scale(diff_bm, vec=(0.016, 0.12, 0.10), verts=fin["verts"])
        bmesh.ops.translate(diff_bm, vec=(sx, tail_sweep_y(sx) - 0.032, 0.268), verts=fin["verts"])

    bmesh.ops.recalc_face_normals(diff_bm, faces=diff_bm.faces)
    link_mesh("RearDiffuser_MatteBlack", diff_bm, mats["tail_matte_black"], parent=body_group, smooth_angle_deg=30)

    add_trim_tube(
        "RearDiffuser_RedStripe",
        [
            (-0.44, tail_sweep_y(0.44) - 0.010, 0.235),
            (-0.41, tail_sweep_y(0.41) - 0.006, 0.335),
            (0.0, tail_sweep_y(0.0) - 0.004, 0.342),
            (0.41, tail_sweep_y(0.41) - 0.006, 0.335),
            (0.44, tail_sweep_y(0.44) - 0.010, 0.235),
        ],
        radius=0.0075,
        mat=mats["accent_red"],
    )

    rtip_bm = bmesh.new()
    rbore_bm = bmesh.new()
    for sign in (1.0, -1.0):
        cx = sign * 0.51
        cy = tail_sweep_y(cx) - 0.004
        cz = 0.262
        segs_e = 14
        r_out, r_in = 0.054, 0.043
        y_back, y_front = cy - 0.14, cy + 0.025
        v_of, v_ob, v_if, v_ib = [], [], [], []
        for k in range(segs_e):
            ang = 2 * math.pi * k / segs_e
            ca, sa = math.cos(ang), math.sin(ang)
            v_of.append(rtip_bm.verts.new(Vector((cx + r_out * ca, y_front, cz + r_out * sa))))
            v_ob.append(rtip_bm.verts.new(Vector((cx + r_out * ca, y_back, cz + r_out * sa))))
            v_if.append(rtip_bm.verts.new(Vector((cx + r_in * ca, y_front, cz + r_in * sa))))
            v_ib.append(rtip_bm.verts.new(Vector((cx + r_in * ca, y_back, cz + r_in * sa))))
        for k in range(segs_e):
            kn = (k + 1) % segs_e
            rtip_bm.faces.new((v_ob[k], v_of[k], v_of[kn], v_ob[kn]))
            rtip_bm.faces.new((v_of[k], v_if[k], v_if[kn], v_of[kn]))
            rtip_bm.faces.new((v_if[k], v_ib[k], v_ib[kn], v_if[kn]))

        bore = bmesh.ops.create_cone(rbore_bm, cap_ends=True, segments=12, radius1=r_in * 0.96, radius2=r_in * 0.96, depth=0.10)
        bmesh.ops.rotate(rbore_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=bore["verts"])
        bmesh.ops.translate(rbore_bm, vec=(cx, cy - 0.045, cz), verts=bore["verts"])

    bmesh.ops.recalc_face_normals(rtip_bm, faces=rtip_bm.faces)
    link_mesh("Exhaust_RearDualTips", rtip_bm, mats["chrome"], parent=body_group, smooth_angle_deg=42)
    link_mesh("Exhaust_RearDualBores", rbore_bm, mats["tail_matte_black"], parent=body_group)

    # Rear White License Plate + Subtle Dark Surround + Rear Oval Emblem
    pl_bm = bmesh.new()
    res_p = bmesh.ops.create_cube(pl_bm, size=1.0)
    bmesh.ops.scale(pl_bm, vec=(0.38, 0.014, 0.092), verts=res_p["verts"])
    bmesh.ops.translate(pl_bm, vec=(0.0, tail_sweep_y(0.0) + 0.008, 0.485), verts=res_p["verts"])
    link_mesh("Rear_LicensePlate", pl_bm, mats["plate_white"], parent=body_group)

    rem_bm = bmesh.new()
    rec = bmesh.ops.create_cone(rem_bm, cap_ends=True, segments=14, radius1=0.046, radius2=0.046, depth=0.014)
    bmesh.ops.rotate(rem_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=rec["verts"])
    bmesh.ops.scale(rem_bm, vec=(1.35, 1.0, 0.68), verts=rec["verts"])
    bmesh.ops.translate(rem_bm, vec=(0.0, tail_sweep_y(0.0) - 0.004, 0.875), verts=rec["verts"])
    link_mesh("RearHatch_Emblem", rem_bm, mats["chrome"], parent=body_group, smooth_angle_deg=34)

    # -----------------------------------------------------------------------
    # Sculpted Wrap-Around Two-Piece LED Taillights + Reverse Strip + Bumper Reflectors
    # -----------------------------------------------------------------------
    tl_bm = bmesh.new()
    rev_bm = bmesh.new()
    for sign in (1.0, -1.0):
        # Smooth contoured quad cluster hugging tailgate & rear quarter curve
        y_in = tail_sweep_y(0.24) + 0.002
        y_mid = tail_sweep_y(0.48) + 0.004
        y_out = tail_sweep_y(0.71) + 0.002
        ring_top = [
            Vector((sign * 0.24, y_in, 0.905)),
            Vector((sign * 0.48, y_mid, 0.915)),
            Vector((sign * 0.71, y_out, 0.918)),
        ]
        ring_bot = [
            Vector((sign * 0.25, y_in, 0.858)),
            Vector((sign * 0.48, y_mid, 0.858)),
            Vector((sign * 0.70, y_out, 0.848)),
        ]
        vt_f = [tl_bm.verts.new(p) for p in ring_top]
        vb_f = [tl_bm.verts.new(p) for p in ring_bot]
        vt_b = [tl_bm.verts.new(Vector((p.x, p.y - 0.025, p.z))) for p in ring_top]
        vb_b = [tl_bm.verts.new(Vector((p.x, p.y - 0.025, p.z))) for p in ring_bot]
        for k in range(2):
            tl_bm.faces.new((vt_f[k], vt_f[k + 1], vb_f[k + 1], vb_f[k]) if sign < 0 else (vb_f[k], vb_f[k + 1], vt_f[k + 1], vt_f[k]))
            tl_bm.faces.new((vt_b[k], vt_b[k + 1], vt_f[k + 1], vt_f[k]) if sign < 0 else (vt_f[k], vt_f[k + 1], vt_b[k + 1], vt_b[k]))
            tl_bm.faces.new((vb_f[k], vb_f[k + 1], vb_b[k + 1], vb_b[k]) if sign < 0 else (vb_b[k], vb_b[k + 1], vb_f[k + 1], vb_f[k]))
        tl_bm.faces.new((vt_f[2], vt_b[2], vb_b[2], vb_f[2]) if sign < 0 else (vb_f[2], vb_b[2], vt_b[2], vt_f[2]))
        tl_bm.faces.new((vt_b[0], vt_f[0], vb_f[0], vb_b[0]) if sign < 0 else (vb_b[0], vb_f[0], vt_f[0], vt_b[0]))

        # Slim flush white reverse strip right under inner half of taillight
        rv = bmesh.ops.create_cube(rev_bm, size=1.0)
        bmesh.ops.scale(rev_bm, vec=(0.22, 0.022, 0.018), verts=rv["verts"])
        bmesh.ops.translate(rev_bm, vec=(sign * 0.37, tail_sweep_y(0.37) - 0.002, 0.850), verts=rv["verts"])

    bmesh.ops.recalc_face_normals(tl_bm, faces=tl_bm.faces)
    bmesh.ops.recalc_face_normals(rev_bm, faces=rev_bm.faces)
    link_mesh("TaillightLamps", tl_bm, mats["taillight_lamp"], parent=body_group, smooth_angle_deg=28)
    link_mesh("TaillightReverseStrip", rev_bm, mats["reverse_white"], parent=body_group)

    # Flush red rear bumper corner reflector strips (matching reference rear ortho)
    rmk_bm = bmesh.new()
    for sign in (1.0, -1.0):
        rf = bmesh.ops.create_cube(rmk_bm, size=1.0)
        bmesh.ops.scale(rmk_bm, vec=(0.11, 0.018, 0.018), verts=rf["verts"])
        bmesh.ops.rotate(rmk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(sign * -20), 3, "Z"), verts=rf["verts"])
        bmesh.ops.translate(rmk_bm, vec=(sign * 0.56, tail_sweep_y(0.56) + 0.004, 0.59), verts=rf["verts"])
    link_mesh("RearSideMarkers", rmk_bm, mats["rear_marker"], parent=body_group)

    # Subtle hidden amber blinker indicator tucked inside mirror edge (for hazard toggle)
    mk_bm = bmesh.new()
    for sign in (1.0, -1.0):
        res = bmesh.ops.create_cube(mk_bm, size=1.0)
        bmesh.ops.scale(mk_bm, vec=(0.012, 0.048, 0.010), verts=res["verts"])
        bmesh.ops.translate(mk_bm, vec=(sign * 0.905, -0.49, 0.980), verts=res["verts"])
    link_mesh("MarkerLamps", mk_bm, mats["amber_lamp"], parent=body_group)

    # Inner Wheel Wells
    ww_bm = bmesh.new()
    for wy, zc, wr in [(WHEEL_FRONT_Y, WHEEL_RADIUS_F, ARCH_RADIUS_F - 0.010), (WHEEL_REAR_Y, WHEEL_RADIUS_R, ARCH_RADIUS_R - 0.010)]:
        for sign in (1.0, -1.0):
            x_out = sign * 0.83
            x_in = sign * 0.42
            v_out, v_in = [], []
            for deg in ARCH_DEGS:
                ang = math.radians(deg)
                py = wy - wr * math.cos(ang)
                pz = max(0.225, zc + wr * math.sin(ang))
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

    # Wheel Arch Lip Flares + Gloss-Black Lower Side Skirts
    wb_bm = bmesh.new()
    arch_cfgs = [
        (WHEEL_FRONT_Y, WHEEL_RADIUS_F, ARCH_RADIUS_F, 0.875, 0.022),
        (WHEEL_REAR_Y, WHEEL_RADIUS_R, ARCH_RADIUS_R, 0.885, 0.028),
    ]
    for yc, zc, ra, base_hw, bulge in arch_cfgs:
        for sign in (1.0, -1.0):
            wgrid = []
            for deg in ARCH_DEGS:
                ang = math.radians(deg)
                dy = -math.cos(ang)
                dz = math.sin(ang)
                crest_env = max(0.0, math.sin(ang)) ** 0.65
                b = bulge * crest_env
                lip_hw = base_hw + b
                prof = [
                    (lip_hw - 0.048, -0.004),
                    (lip_hw + 0.004, 0.000),
                    (lip_hw + 0.008, 0.016),
                    (base_hw + b * 0.35, 0.045),
                ]
                row = []
                for x_off, r_off in prof:
                    rr = ra + r_off
                    yy = yc + rr * dy
                    zz = max(0.205, zc + rr * dz)
                    row.append(wb_bm.verts.new(Vector((sign * x_off, yy, zz))))
                wgrid.append(row)
            for i in range(len(wgrid) - 1):
                for j in range(len(wgrid[i]) - 1):
                    v1, v2 = wgrid[i][j], wgrid[i][j + 1]
                    v3, v4 = wgrid[i + 1][j + 1], wgrid[i + 1][j]
                    f = wb_bm.faces.new((v1, v2, v3, v4) if sign > 0 else (v4, v3, v2, v1))
                    f.material_index = 1 if j == 0 else 0

    for sign in (1.0, -1.0):
        sgrid = []
        for yy in (-0.93, -0.50, 0.0, 0.50, 0.94):
            p = body_profile_at_y(yy)
            hw_sk = p["hw_sill"] + 0.026
            pts = [
                (hw_sk - 0.085, 0.195),
                (hw_sk + 0.012, 0.198),
                (hw_sk + 0.016, 0.232),
                (hw_sk + 0.002, 0.268),
                (hw_sk - 0.055, 0.285),
            ]
            sgrid.append([wb_bm.verts.new(Vector((sign * px, yy, pz))) for px, pz in pts])
        for i in range(len(sgrid) - 1):
            for j in range(len(sgrid[i]) - 1):
                v1, v2 = sgrid[i][j], sgrid[i][j + 1]
                v3, v4 = sgrid[i + 1][j + 1], sgrid[i + 1][j]
                f = wb_bm.faces.new((v1, v2, v3, v4) if sign > 0 else (v4, v3, v2, v1))
                f.material_index = 1

    bmesh.ops.recalc_face_normals(wb_bm, faces=wb_bm.faces)
    link_mesh("Widebody_Flares", wb_bm, [mats["paint"], mats["trim_dark"]], parent=body_group, smooth_angle_deg=32)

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
    bmesh.ops.scale(s_bm, vec=(1.36, 0.34, 0.22), verts=db["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, -0.48, 0.82), verts=db["verts"])

    cc = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(0.18, 0.84, 0.18), verts=cc["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, -0.18, 0.36), verts=cc["verts"])

    scr = bmesh.ops.create_cube(s_bm, size=1.0)
    bmesh.ops.scale(s_bm, vec=(0.22, 0.025, 0.13), verts=scr["verts"])
    bmesh.ops.translate(s_bm, vec=(0.0, -0.40, 0.98), verts=scr["verts"])

    link_mesh("Cabin_Seats_And_Dash", s_bm, mats["interior"], parent=int_group)

    sh_bm = bmesh.new()
    r_rod = bmesh.ops.create_cone(sh_bm, cap_ends=True, segments=6, radius1=0.013, radius2=0.013, depth=0.18)
    bmesh.ops.translate(sh_bm, vec=(0.0, -0.18, 0.52), verts=r_rod["verts"])
    link_mesh("Sport_Shifter", sh_bm, mats["chrome"], parent=int_group)

    sw_pivot = create_empty("SteeringWheelPivot", (0.34, -0.34, 0.83), int_group)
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
        bmesh.ops.scale(ch_bm, vec=(0.068, 3.65, 0.085), verts=rr["verts"])
        bmesh.ops.translate(ch_bm, vec=(rx, -0.02, 0.235), verts=rr["verts"])
    for cy, cz, cw in [(-1.82, 0.42, 1.02), (-1.32, 0.26, 0.96), (-0.75, 0.56, 1.28), (1.33, 0.29, 0.96)]:
        cm = bmesh.ops.create_cube(ch_bm, size=1.0)
        bmesh.ops.scale(ch_bm, vec=(cw, 0.055, 0.13 if cy != -0.75 else 0.48), verts=cm["verts"])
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
    bmesh.ops.scale(vbm, vec=(0.44, 0.24, 0.075), verts=vc["verts"])
    bmesh.ops.translate(vbm, vec=(-0.10, 0.0, 0.175), verts=vc["verts"])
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
            Vector((0.0, 1.40, 0.24)),
            Vector((0.0, 1.72, 0.265)),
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
    bmesh.ops.translate(muf_bm, vec=(0.0, 1.80, 0.265), verts=muf["verts"])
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
    r_rim = radius * 0.725
    r_outer = radius
    hw = width * 0.5
    prof = [
        (r_rim, -hw * 0.86),
        (r_rim + 0.018, -hw * 0.99),
        (r_outer - 0.018, -hw * 0.97),
        (r_outer, -hw * 0.84),
        (r_outer, hw * 0.84),
        (r_outer - 0.018, hw * 0.97),
        (r_rim + 0.018, hw * 0.99),
        (r_rim, hw * 0.86),
    ]
    segs = 24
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
    outer_face_x = sign * (hw * 0.93)
    step_x = sign * (hw * 0.58)
    rim_prof = [
        (r_rim + 0.005, outer_face_x),
        (r_rim - 0.014, outer_face_x),
        (r_rim - 0.020, step_x),
        (r_rim - 0.020, -sign * (hw * 0.78)),
        (r_rim + 0.005, -sign * (hw * 0.86)),
        (r_rim - 0.008, -sign * (hw * 0.86)),
        (r_rim - 0.028, -sign * (hw * 0.76)),
        (r_rim - 0.028, step_x),
        (r_rim - 0.004, sign * (hw * 0.76)),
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
    hub_x = sign * (hw * 0.64)
    spoke_len = r_rim - 0.048

    cap = bmesh.ops.create_cone(dark_bm, cap_ends=True, segments=10, radius1=0.056, radius2=0.050, depth=0.030)
    bmesh.ops.rotate(dark_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=cap["verts"])
    bmesh.ops.translate(dark_bm, vec=(hub_x + sign * 0.012, 0, 0), verts=cap["verts"])

    for k in range(5):
        base_ang = math.radians(k * 72)
        for splay in (-0.21, 0.21):
            ang = base_ang + splay
            r_mid = 0.044 + spoke_len * 0.5
            sp = bmesh.ops.create_cube(spk_bm, size=1.0)
            bmesh.ops.scale(spk_bm, vec=(0.018, 0.018, spoke_len * 1.04), verts=sp["verts"])
            bmesh.ops.rotate(spk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(sign * -0.06, 3, "Y"), verts=sp["verts"])
            bmesh.ops.rotate(spk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(splay * 0.35, 3, "X"), verts=sp["verts"])
            bmesh.ops.translate(spk_bm, vec=(hub_x + sign * 0.016, 0, r_mid), verts=sp["verts"])
            bmesh.ops.rotate(spk_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(ang, 3, "X"), verts=sp["verts"])

            dk = bmesh.ops.create_cube(dark_bm, size=1.0)
            bmesh.ops.scale(dark_bm, vec=(0.022, 0.026, spoke_len * 1.02), verts=dk["verts"])
            bmesh.ops.translate(dark_bm, vec=(hub_x + sign * 0.004, 0, r_mid), verts=dk["verts"])
            bmesh.ops.rotate(dark_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(ang, 3, "X"), verts=dk["verts"])

    for k in range(5):
        lug_ang = math.radians(k * 72 + 36)
        lug = bmesh.ops.create_cone(lug_bm, cap_ends=True, segments=6, radius1=0.008, radius2=0.008, depth=0.018)
        bmesh.ops.rotate(lug_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=lug["verts"])
        bmesh.ops.translate(
            lug_bm,
            vec=(hub_x + sign * 0.026, 0.036 * math.sin(lug_ang), 0.036 * math.cos(lug_ang)),
            verts=lug["verts"],
        )

    link_mesh(name + "_AlloySpokes", spk_bm, mats["cast_alu"], parent=wheel_spin)
    link_mesh(name + "_DarkPockets", dark_bm, mats["wheel_dark"], parent=wheel_spin)
    link_mesh(name + "_LugNuts", lug_bm, mats["chrome"], parent=wheel_spin)

    rot_bm = bmesh.new()
    rot = bmesh.ops.create_cone(rot_bm, cap_ends=True, segments=16, radius1=0.182, radius2=0.182, depth=0.022)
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
        bmesh.ops.scale(cal_bm, vec=(0.055, 0.085, 0.125), verts=cal_bm.verts)
        bmesh.ops.translate(cal_bm, vec=(sign * 0.025, 0.12, 0.02), verts=cal_bm.verts)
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
        bmesh.ops.scale(cal_bm, vec=(0.055, 0.080, 0.115), verts=cal_bm.verts)
        bmesh.ops.translate(cal_bm, vec=(sign * 0.025, -0.115, 0.02), verts=cal_bm.verts)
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
