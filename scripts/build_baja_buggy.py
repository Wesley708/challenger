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
    """Link a mesh with flat low-poly shading (default) or crease-preserving auto-smooth."""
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


def srgb_to_linear(hex_str):
    h = hex_str.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    return tuple(((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92 for c in (r, g, b))


def create_materials():
    mats = {}
    # Rich off-road petrol-blue Buggy Off-Road V8 chassis & fenders (#2b6d8f sRGB -> linear)
    mats["paint"] = make_material(
        "CarPaint_BajaPetrolBlue",
        base_color=srgb_to_linear("#2b6d8f"),
        metallic=0.12,
        roughness=0.42,
        clearcoat=0.0,
    )
    # Dark gunmetal-slate tubular roll cage & front bullbar bumper (#23272e)
    mats["cage_metal"] = make_material(
        "RollCage_MetallicGray",
        base_color=srgb_to_linear("#23272e"),
        metallic=0.52,
        roughness=0.44,
    )
    # Brushed light steel for lower skid plate & suspension hardware
    mats["skid_alu"] = make_material(
        "SkidPlate_BrushedSteel",
        base_color=(0.28, 0.30, 0.33),
        metallic=0.78,
        roughness=0.36,
    )
    # Dark charcoal trim (grille mesh, dash bezel, intake housing)
    mats["trim_dark"] = make_material(
        "Trim_DarkCharcoal",
        base_color=srgb_to_linear("#16181c"),
        metallic=0.16,
        roughness=0.54,
    )
    # Dark gunmetal-charcoal interior tub, dashboard & sport bucket seats (#23272e)
    mats["interior"] = make_material(
        "Interior_DarkGray",
        base_color=srgb_to_linear("#23272e"),
        metallic=0.08,
        roughness=0.68,
    )
    mats["seat_bolster"] = make_material(
        "Seat_CharcoalFabric",
        base_color=srgb_to_linear("#1a1d23"),
        metallic=0.02,
        roughness=0.82,
    )
    # Structural ladder frame & heavy off-road steel
    mats["chassis"] = make_material(
        "Chassis_OffRoadSteel",
        base_color=(0.055, 0.060, 0.068),
        metallic=0.65,
        roughness=0.48,
    )
    # Exposed rear engine cast aluminum & valve covers
    mats["cast_alu"] = make_material(
        "Engine_CastAluminum",
        base_color=(0.42, 0.45, 0.49),
        metallic=0.82,
        roughness=0.30,
    )
    mats["valve_cover"] = make_material(
        "Engine_GunmetalCovers",
        base_color=(0.095, 0.105, 0.120),
        metallic=0.55,
        roughness=0.42,
    )
    mats["exhaust_steel"] = make_material(
        "Exhaust_HeatSteel",
        base_color=(0.48, 0.43, 0.38),
        metallic=0.88,
        roughness=0.34,
    )
    # Windshield semi-transparent dark tinted glass (side windows remain completely open)
    mats["glass"] = make_material(
        "Windshield_Tint",
        base_color=(0.035, 0.060, 0.090),
        metallic=0.08,
        roughness=0.14,
        clearcoat=0.35,
        clearcoat_roughness=0.08,
        alpha=0.52,
    )
    # Materials reserved for Step 2 (wheels, brakes, coil springs, headlights, taillights)
    mats["rubber"] = make_material(
        "Tire_MudRubber",
        base_color=srgb_to_linear("#16181c"),
        metallic=0.02,
        roughness=0.88,
    )
    mats["coil_spring"] = make_material(
        "Suspension_CoilSpring",
        base_color=(0.14, 0.36, 0.56),
        metallic=0.45,
        roughness=0.34,
    )
    mats["brake_rotor"] = make_material(
        "Brake_RotorSteel",
        base_color=(0.32, 0.34, 0.38),
        metallic=0.85,
        roughness=0.38,
    )
    mats["caliper_red"] = make_material(
        "Brake_CaliperRed",
        base_color=(0.68, 0.04, 0.03),
        metallic=0.36,
        roughness=0.34,
    )
    mats["headlight_lamp"] = make_material(
        "Lamp_Headlight",
        base_color=(1.0, 0.94, 0.82),
        metallic=0.06,
        roughness=0.12,
        emission=(1.0, 0.91, 0.72),
        emission_strength=1.25,
    )
    mats["taillight_lamp"] = make_material(
        "Lamp_Taillight",
        base_color=(0.56, 0.025, 0.012),
        metallic=0.04,
        roughness=0.18,
        emission=(1.0, 0.12, 0.025),
        emission_strength=1.45,
    )
    mats["wheel_alloy"] = make_material(
        "Wheel_BeadlockAlloy",
        base_color=(0.105, 0.118, 0.142),
        metallic=0.80,
        roughness=0.30,
    )
    mats["wheel_dark"] = make_material(
        "Wheel_DarkPocket",
        base_color=(0.028, 0.032, 0.038),
        metallic=0.45,
        roughness=0.44,
    )
    mats["chrome"] = make_material(
        "Chrome_BeadlockBolts",
        base_color=(0.76, 0.78, 0.82),
        metallic=0.96,
        roughness=0.14,
    )
    return mats


# ---------------------------------------------------------------------------
# Buggy Off-Road V8 Proportions (Faces -Y, +Z Up, +X Driver Left)
# Ground z = 0.0 when mounted on Step 2 mud-terrain wheels (r ~ 0.42..0.43 m)
# ---------------------------------------------------------------------------
WHEEL_FRONT_Y = -1.32
WHEEL_REAR_Y = 1.32
WHEEL_RADIUS_F = 0.42
WHEEL_RADIUS_R = 0.43
WHEEL_TRACK_FRONT = 0.96
WHEEL_TRACK_REAR = 0.98

ARCH_RADIUS_F = 0.55
ARCH_RADIUS_R = 0.57
ARCH_DEGS = (-16.0, 24.0, 64.0, 116.0, 156.0, 196.0)

FLOOR_Z = 0.37


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def add_tube_path(bm, points, radius=0.024, segs=6, mat_index=0, cap_ends=True):
    """Sweep a low-poly polygonal tube cleanly along a 3D polyline."""
    if len(points) < 2:
        return
    rings = []
    for idx, raw_pt in enumerate(points):
        pt = Vector(raw_pt)
        if idx == 0:
            tan = (Vector(points[1]) - pt).normalized()
        elif idx == len(points) - 1:
            tan = (pt - Vector(points[-2])).normalized()
        else:
            t_in = (pt - Vector(points[idx - 1])).normalized()
            t_out = (Vector(points[idx + 1]) - pt).normalized()
            tan = (t_in + t_out)
            tan = tan.normalized() if tan.length > 1e-5 else t_out
        quat = tan.to_track_quat("Z", "Y")
        ring = [
            bm.verts.new(
                pt
                + (
                    quat
                    @ Vector(
                        (
                            radius * math.cos(2.0 * math.pi * k / segs),
                            radius * math.sin(2.0 * math.pi * k / segs),
                            0.0,
                        )
                    )
                )
            )
            for k in range(segs)
        ]
        rings.append(ring)

    for i in range(len(rings) - 1):
        for k in range(segs):
            kn = (k + 1) % segs
            f = bm.faces.new((rings[i][k], rings[i][kn], rings[i + 1][kn], rings[i + 1][k]))
            f.material_index = mat_index

    if cap_ends:
        f_start = bm.faces.new(list(reversed(rings[0])))
        f_start.material_index = mat_index
        f_end = bm.faces.new(rings[-1])
        f_end.material_index = mat_index


def add_box(bm, center, size, rot_euler=(0.0, 0.0, 0.0), mat_index=0):
    res = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=res["verts"])
    if any(abs(a) > 1e-5 for a in rot_euler):
        rot_m = Euler(rot_euler, "XYZ").to_matrix()
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=rot_m, verts=res["verts"])
    bmesh.ops.translate(bm, vec=center, verts=res["verts"])
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = mat_index
    return res["verts"]


def arch_points(yc, r_arch, z_center):
    pts = []
    for deg in ARCH_DEGS:
        ang = math.radians(deg)
        yy = yc - r_arch * math.cos(ang)
        zz = max(FLOOR_Z + 0.04, z_center + r_arch * math.sin(ang))
        pts.append((yy, zz))
    return pts


def _hood_center_z(y):
    """Smooth sloped Buggy Off-Road V8 hood centerline rising from nose (y=-1.90) to cowl (y=-0.64)."""
    t = smoothstep(-1.90, -0.64, y)
    return 0.895 + 0.230 * t


def _add_half_quad(bm, v0, v1, v2, v3, mat_index=0):
    """Create a quad face safely ignoring degenerate edges."""
    verts = [v0, v1, v2, v3]
    uniq = []
    for v in verts:
        if v not in uniq:
            uniq.append(v)
    if len(uniq) >= 3:
        f = bm.faces.new(uniq)
        f.material_index = mat_index
        return f
    return None


def _add_half_tri(bm, v0, v1, v2, mat_index=0):
    if v0 != v1 and v1 != v2 and v2 != v0:
        f = bm.faces.new((v0, v1, v2))
        f.material_index = mat_index
        return f
    return None


# ---------------------------------------------------------------------------
# 1. Continuous Faceted Petrol-Blue Body (Single Sculpted bmesh + X-Mirror),
#    Integrated Trapezoidal Open-Door Sides, Tapered Rear & Chamfered Fenders
# ---------------------------------------------------------------------------
def build_body_and_panels(mats, root):
    body_group = create_empty("BodyShell", (0, 0, 0), root)
    bm = bmesh.new()

    # Build positive-X half-body (x >= 0), then mirror symmetrically across X=0 and weld centerline.
    # Station schema: (y, x_sh, z_top, x_waist, z_waist, x_bot, z_bot, x_in, z_in)
    # Continuous from nose fascia (y=-1.90) -> front arch -> trapezoidal open door -> rear arch -> tail (y=+1.95).
    hull_stations = [
        (-1.90, 0.44, 0.875, 0.46, 0.720, 0.42, 0.560, 0.34, 0.580),  # 0: Narrow front nose corner
        (-1.80, 0.47, 0.895, 0.50, 0.730, 0.46, 0.560, 0.38, 0.580),  # 1: Front fender arch toe
        (-1.64, 0.51, 0.935, 0.54, 0.820, 0.51, 0.740, 0.43, 0.680),  # 2: Front arch 148 deg
        (-1.46, 0.54, 0.980, 0.56, 0.910, 0.53, 0.920, 0.45, 0.820),  # 3: Front arch crest lead
        (-1.18, 0.56, 1.025, 0.58, 0.940, 0.55, 0.930, 0.47, 0.830),  # 4: Front arch crest rear
        (-0.92, 0.59, 1.060, 0.61, 0.840, 0.56, 0.740, 0.50, 0.660),  # 5: Front arch 32 deg
        (-0.74, 0.62, 1.080, 0.67, 0.680, 0.56, 0.450, 0.52, 0.460),  # 6: Front fender heel / cowl blend
        (-0.64, 0.64, 1.070, 0.72, 0.640, 0.59, 0.410, 0.57, 0.430),  # 7: Cowl / front door top corner
        (-0.46, 0.72, 0.730, 0.80, 0.570, 0.65, 0.390, 0.63, 0.420),  # 8: Trapezoid door front bottom
        (-0.16, 0.73, 0.710, 0.82, 0.560, 0.66, 0.390, 0.64, 0.420),  # 9: Trapezoid door mid waist
        (0.18, 0.73, 0.740, 0.81, 0.580, 0.66, 0.400, 0.64, 0.430),   # 10: Trapezoid door rear bottom
        (0.44, 0.68, 0.950, 0.79, 0.680, 0.63, 0.420, 0.60, 0.450),   # 11: Trapezoid door rear slope up
        (0.64, 0.64, 1.120, 0.74, 0.780, 0.59, 0.450, 0.57, 0.470),   # 12: Rear quarter shoulder
        (0.76, 0.63, 1.110, 0.70, 0.740, 0.58, 0.560, 0.56, 0.580),   # 13: Rear fender arch toe
        (0.94, 0.62, 1.090, 0.66, 0.860, 0.57, 0.820, 0.55, 0.780),   # 14: Rear arch 148 deg
        (1.18, 0.61, 1.060, 0.64, 0.960, 0.56, 0.950, 0.54, 0.850),   # 15: Rear arch crest lead
        (1.46, 0.60, 1.030, 0.63, 0.950, 0.55, 0.940, 0.53, 0.840),   # 16: Rear arch crest rear
        (1.70, 0.59, 0.990, 0.63, 0.840, 0.55, 0.760, 0.53, 0.720),   # 17: Rear arch 32 deg
        (1.86, 0.58, 0.960, 0.64, 0.760, 0.56, 0.660, 0.54, 0.680),   # 18: Rear fender heel taper
        (1.95, 0.56, 0.940, 0.63, 0.760, 0.56, 0.680, 0.52, 0.700),   # 19: Tapered tail cap
    ]

    # Build continuous side hull rings (each ring: [v_in_bot, v_in_top, v_sh, v_waist, v_bot])
    hull_rings = []
    for idx, (yy, x_sh, z_top, x_w, z_w, x_b, z_b, x_in, z_in) in enumerate(hull_stations):
        z_lip_in = max(z_in + 0.03, z_top - 0.028)
        v_ib = bm.verts.new(Vector((x_in, yy, z_in)))
        v_it = bm.verts.new(Vector((x_in + 0.02, yy, z_lip_in)))
        v_sh = bm.verts.new(Vector((x_sh, yy, z_top)))
        v_wa = bm.verts.new(Vector((x_w, yy, z_w)))
        v_bo = bm.verts.new(Vector((x_b, yy, z_b)))
        hull_rings.append((v_ib, v_it, v_sh, v_wa, v_bo))

    for i in range(len(hull_rings) - 1):
        r0 = hull_rings[i]
        r1 = hull_rings[i + 1]
        # 5 segments wrapping around the closed hull wall
        for j in range(5):
            jn = (j + 1) % 5
            # Inner cockpit walls (indices 0->1 inside cabin stations 7..12) get interior dark tint
            mat_i = 2 if (j == 0 and 6 <= i <= 18) else 0
            _add_half_quad(bm, r0[j], r1[j], r1[jn], r0[jn], mat_index=mat_i)

    # Cap rear quarter tail face cleanly (station 19)
    rt = hull_rings[-1]
    _add_half_quad(bm, rt[0], rt[1], rt[2], rt[3], mat_index=0)
    _add_half_tri(bm, rt[0], rt[3], rt[4], mat_index=0)

    # Integrated Sloped Hood + Cowl stitched directly to hull_rings[0..7] shoulder vertices!
    # Stations 0..7 share exact v_sh = hull_rings[i][2], eliminating any seam/gap.
    hood_rows = []
    for i in range(8):
        yy = hull_stations[i][0]
        x_sh = hull_stations[i][1]
        z_sh = hull_stations[i][2]
        t_y = smoothstep(-1.90, -0.64, yy)
        zc = _hood_center_z(yy)
        x_dome = 0.14 + 0.05 * t_y
        z_dome = zc - 0.012
        v_c = bm.verts.new(Vector((0.0, yy, zc)))
        v_d = bm.verts.new(Vector((x_dome, yy, z_dome)))
        v_s = hull_rings[i][2]  # Directly stitch to side hull shoulder!
        hood_rows.append((v_c, v_d, v_s))

    for i in range(len(hood_rows) - 1):
        for j in range(2):
            _add_half_quad(
                bm,
                hood_rows[i][j],
                hood_rows[i + 1][j],
                hood_rows[i + 1][j + 1],
                hood_rows[i][j + 1],
                mat_index=0,
            )

    # Cowl rear lip folding cleanly down behind hood (station 7 -> firewall base)
    cowl_c = bm.verts.new(Vector((0.0, -0.57, _hood_center_z(-0.64) - 0.022)))
    cowl_d = bm.verts.new(Vector((0.22, -0.57, _hood_center_z(-0.64) - 0.028)))
    cowl_s = hull_rings[7][1]
    _add_half_quad(bm, hood_rows[7][0], cowl_c, cowl_d, hood_rows[7][1], mat_index=0)
    _add_half_quad(bm, hood_rows[7][1], cowl_d, cowl_s, hood_rows[7][2], mat_index=0)

    # Continuous Front Nose Fascia stitched directly to hood tip (row 0) & front hull corner (ring 0)
    # Center trapezoidal grille cutout spans x=0..0.285 at top (z=0.838) down to x=0..0.220 at bottom (z=0.618)
    v_brow_c = bm.verts.new(Vector((0.0, -1.925, 0.855)))
    v_brow_d = bm.verts.new(Vector((0.285, -1.918, 0.842)))
    v_brow_o = bm.verts.new(Vector((0.44, -1.905, 0.835)))
    v_chin_c = bm.verts.new(Vector((0.0, -1.875, 0.560)))
    v_chin_g = bm.verts.new(Vector((0.220, -1.884, 0.612)))
    v_chin_o = hull_rings[0][4]  # Nose bottom corner (0.42, -1.90, 0.560)
    v_cheek_m = hull_rings[0][3]  # Nose outer waist (0.46, -1.90, 0.720)

    # Upper nose brow lip
    _add_half_quad(bm, hood_rows[0][0], hood_rows[0][1], v_brow_d, v_brow_c, mat_index=0)
    _add_half_quad(bm, hood_rows[0][1], hood_rows[0][2], v_brow_o, v_brow_d, mat_index=0)
    # Headlight cheek (between trapezoidal grille edge x=0.285..0.220 and nose outer side x=0.44..0.46)
    _add_half_quad(bm, v_brow_d, v_brow_o, v_cheek_m, v_chin_g, mat_index=0)
    _add_half_tri(bm, v_chin_g, v_cheek_m, v_chin_o, mat_index=0)
    # Lower painted chin bar below trapezoidal grille
    _add_half_quad(bm, v_chin_g, v_chin_o, bm.verts.new(Vector((0.220, -1.860, 0.540))), v_chin_c, mat_index=0)
    # Recessed dark trapezoidal grille pocket face (pushed 2 cm inward)
    v_gr_tc = bm.verts.new(Vector((0.0, -1.898, 0.840)))
    v_gr_to = bm.verts.new(Vector((0.280, -1.892, 0.834)))
    v_gr_bo = bm.verts.new(Vector((0.216, -1.862, 0.612)))
    v_gr_bc = bm.verts.new(Vector((0.0, -1.860, 0.606)))
    _add_half_quad(bm, v_brow_c, v_brow_d, v_gr_to, v_gr_tc, mat_index=1)
    _add_half_quad(bm, v_brow_d, v_chin_g, v_gr_bo, v_gr_to, mat_index=1)
    _add_half_quad(bm, v_chin_g, v_chin_c, v_gr_bc, v_gr_bo, mat_index=1)
    _add_half_quad(bm, v_gr_tc, v_gr_to, v_gr_bo, v_gr_bc, mat_index=1)

    # -----------------------------------------------------------------------
    # Extruded Chamfered Front & Rear Flared Fenders anchored to side hull!
    # -----------------------------------------------------------------------
    def build_chamfered_fender_extrusion(station_indices, flare_widths, z_crests, z_arch_lows, z_arch_ceils):
        f_rings = []
        for k, s_idx in enumerate(station_indices):
            yy, x_sh, z_top, _, _, x_b, _, _, _ = hull_stations[s_idx]
            fw = flare_widths[k]
            zc = z_crests[k]
            zlo = z_arch_lows[k]
            zce = z_arch_ceils[k]

            v_root = hull_rings[s_idx][2]  # Anchored directly onto continuous body shoulder!
            v_sh_in = bm.verts.new(Vector((x_sh + fw * 0.42, yy, zc)))
            v_crest = bm.verts.new(Vector((x_sh + fw * 0.88, yy, zc - 0.015)))
            v_chamf = bm.verts.new(Vector((x_sh + fw, yy, max(zlo + 0.045, zc - 0.085))))
            v_lip_o = bm.verts.new(Vector((x_sh + fw - 0.025, yy, zlo)))
            v_lip_i = bm.verts.new(Vector((x_sh + fw - 0.068, yy, zlo - 0.016)))
            v_well = bm.verts.new(Vector((x_b + 0.015, yy, zce)))
            f_rings.append((v_root, v_sh_in, v_crest, v_chamf, v_lip_o, v_lip_i, v_well))

        for k in range(len(f_rings) - 1):
            r0 = f_rings[k]
            r1 = f_rings[k + 1]
            for j in range(6):
                _add_half_quad(bm, r0[j], r1[j], r1[j + 1], r0[j + 1], mat_index=0)
            # Connect inner wheel-arch liner down cleanly to hull wall
            _add_half_quad(bm, r0[6], r1[6], hull_rings[station_indices[k + 1]][2], hull_rings[station_indices[k]][2], mat_index=1)

        # Clean beveled end caps at front toe and rear heel
        r_start = f_rings[0]
        _add_half_quad(bm, r_start[0], r_start[1], r_start[2], r_start[6], mat_index=0)
        _add_half_quad(bm, r_start[6], r_start[2], r_start[3], r_start[4], mat_index=0)
        _add_half_tri(bm, r_start[6], r_start[4], r_start[5], mat_index=0)

        r_end = f_rings[-1]
        _add_half_quad(bm, r_end[6], r_end[2], r_end[1], r_end[0], mat_index=0)
        _add_half_quad(bm, r_end[4], r_end[3], r_end[2], r_end[6], mat_index=0)
        _add_half_tri(bm, r_end[5], r_end[4], r_end[6], mat_index=0)

    # Front Flared Fender (anchored cleanly to hull stations 1..6)
    build_chamfered_fender_extrusion(
        station_indices=[1, 2, 3, 4, 5, 6],
        flare_widths=[0.17, 0.38, 0.44, 0.43, 0.36, 0.15],
        z_crests=[0.900, 0.960, 1.020, 1.050, 1.070, 1.080],
        z_arch_lows=[0.630, 0.855, 0.945, 0.955, 0.875, 0.620],
        z_arch_ceils=[0.655, 0.880, 0.975, 0.985, 0.905, 0.650],
    )

    # Rear Flared Fender (anchored cleanly to hull stations 13..18)
    build_chamfered_fender_extrusion(
        station_indices=[13, 14, 15, 16, 17, 18],
        flare_widths=[0.16, 0.37, 0.43, 0.43, 0.35, 0.14],
        z_crests=[1.110, 1.100, 1.080, 1.050, 1.010, 0.970],
        z_arch_lows=[0.680, 0.875, 0.975, 0.965, 0.855, 0.700],
        z_arch_ceils=[0.700, 0.900, 1.000, 0.990, 0.880, 0.720],
    )

    # -----------------------------------------------------------------------
    # Integrated Half-Roof, Slim Flush A-Pillar & Swept C-Pillar Sail Panel
    # -----------------------------------------------------------------------
    roof_rows_half = [
        (-0.16, 0.56, 1.555, 1.525),
        (0.20, 0.58, 1.575, 1.540),
        (0.56, 0.56, 1.555, 1.525),
    ]
    roof_us = [0.0, 0.5, 1.0]
    r_top, r_bot = [], []
    for yy, x_half, zc, ze in roof_rows_half:
        rt_row, rb_row = [], []
        for u in roof_us:
            zz = zc - (zc - ze) * (u * u)
            rt_row.append(bm.verts.new(Vector((u * x_half, yy, zz))))
            rb_row.append(bm.verts.new(Vector((u * x_half, yy, zz - 0.030))))
        r_top.append(rt_row)
        r_bot.append(rb_row)

    for i in range(len(r_top) - 1):
        for j in range(len(roof_us) - 1):
            _add_half_quad(bm, r_top[i][j], r_top[i + 1][j], r_top[i + 1][j + 1], r_top[i][j + 1], mat_index=0)
            _add_half_quad(bm, r_bot[i][j], r_bot[i][j + 1], r_bot[i + 1][j + 1], r_bot[i + 1][j], mat_index=2)
    for j in range(len(roof_us) - 1):
        _add_half_quad(bm, r_top[0][j], r_top[0][j + 1], r_bot[0][j + 1], r_bot[0][j], mat_index=0)
        _add_half_quad(bm, r_top[-1][j], r_bot[-1][j], r_bot[-1][j + 1], r_top[-1][j + 1], mat_index=0)
    for i in range(len(r_top) - 1):
        _add_half_quad(bm, r_top[i][2], r_bot[i][2], r_bot[i + 1][2], r_top[i + 1][2], mat_index=0)

    # Slim chamfered A-pillars integrated smoothly into cowl shoulder & roof front corner
    # (no thick blocks protruding ahead of windshield!)
    ap_b0 = [
        bm.verts.new(Vector((0.555, -0.625, 1.085))),
        bm.verts.new(Vector((0.615, -0.635, 1.072))),
        bm.verts.new(Vector((0.615, -0.595, 1.082))),
        bm.verts.new(Vector((0.555, -0.590, 1.095))),
    ]
    ap_t0 = [
        bm.verts.new(Vector((0.505, -0.175, 1.515))),
        bm.verts.new(Vector((0.560, -0.165, 1.525))),
        bm.verts.new(Vector((0.560, -0.125, 1.520))),
        bm.verts.new(Vector((0.505, -0.130, 1.510))),
    ]
    for k in range(4):
        kn = (k + 1) % 4
        _add_half_quad(bm, ap_b0[k], ap_b0[kn], ap_t0[kn], ap_t0[k], mat_index=0)

    # Integrated upper side-window frame trim rail along roof edge into swept sail panel
    win_rail_pts = [
        Vector((0.555, -0.140, 1.512)),
        Vector((0.575, 0.200, 1.525)),
        Vector((0.560, 0.540, 1.510)),
        Vector((0.655, 0.360, 1.240)),
    ]
    wr_out = [bm.verts.new(p) for p in win_rail_pts[:3]]
    wr_in = [bm.verts.new(Vector((p.x - 0.032, p.y, p.z - 0.022))) for p in win_rail_pts[:3]]
    for k in range(2):
        _add_half_quad(bm, wr_out[k], wr_in[k], wr_in[k + 1], wr_out[k + 1], mat_index=0)

    # Swept B/C-Pillar Sail Panel integrated cleanly onto rear quarter shoulder
    sail_pts = [
        Vector((0.575, 0.42, 1.530)),
        Vector((0.560, 0.56, 1.525)),
        Vector((0.620, 1.02, 1.105)),
        Vector((0.705, 0.98, 1.085)),
        Vector((0.715, 0.58, 1.090)),
        Vector((0.655, 0.36, 1.240)),
    ]
    sv_out = [bm.verts.new(p) for p in sail_pts]
    sv_in = [bm.verts.new(Vector((p.x - 0.036, p.y, p.z))) for p in sail_pts]
    bm.faces.new(list(reversed(sv_out))).material_index = 0
    bm.faces.new(sv_in).material_index = 2
    for k in range(len(sv_out)):
        kn = (k + 1) % len(sv_out)
        _add_half_quad(bm, sv_out[k], sv_out[kn], sv_in[kn], sv_in[k], mat_index=0)

    # Symmetric X-mirror + weld centerline seam (x=0) into one continuous vehicle shell!
    bmesh.ops.mirror(
        bm,
        geom=bm.verts[:] + bm.edges[:] + bm.faces[:],
        matrix=Matrix.Identity(4),
        merge_dist=0.002,
        axis="X",
    )
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.002)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh(
        "CarBody_Main",
        bm,
        [mats["paint"], mats["trim_dark"], mats["interior"]],
        parent=body_group,
    )

    # Trapezoidal Dark Front Grille Frame, Recessed Mesh & Graduated Louvers
    gr_bm = bmesh.new()
    # Angled trapezoid louver slats tapering from top (0.53 m) down to bottom (0.42 m)
    for gz, gw, gy in (
        (0.805, 0.530, -1.908),
        (0.755, 0.495, -1.900),
        (0.705, 0.460, -1.892),
        (0.655, 0.425, -1.884),
    ):
        add_box(gr_bm, (0.0, gy, gz), (gw, 0.016, 0.013), mat_index=0)
    # Center vertical support rib inside trapezoid grille
    add_box(gr_bm, (0.0, -1.892, 0.726), (0.018, 0.020, 0.215), rot_euler=(math.radians(-8.8), 0, 0), mat_index=0)
    # Trapezoid perimeter trim rails
    add_tube_path(
        gr_bm,
        [(-0.285, -1.916, 0.838), (0.285, -1.916, 0.838), (0.220, -1.884, 0.614), (-0.220, -1.884, 0.614), (-0.285, -1.916, 0.838)],
        radius=0.012,
        segs=4,
        mat_index=0,
    )
    bmesh.ops.recalc_face_normals(gr_bm, faces=gr_bm.faces)
    link_mesh("FrontGrille_Mesh", gr_bm, mats["trim_dark"], parent=body_group)

    # Dark Rear Taillight Housings seated cleanly on rear quarter end caps
    tl_h_bm = bmesh.new()
    for sign in (1.0, -1.0):
        add_box(tl_h_bm, (sign * 0.578, 1.956, 0.815), (0.078, 0.024, 0.148), mat_index=0)
    bmesh.ops.recalc_face_normals(tl_h_bm, faces=tl_h_bm.faces)
    link_mesh("Taillight_Housings", tl_h_bm, mats["trim_dark"], parent=body_group)

    # Thin Semi-Transparent Sloped Front Windshield (flush inside A-pillar & roof frame, side windows open!)
    wg_bm = bmesh.new()
    ws_bot_f = [
        wg_bm.verts.new(Vector((-0.555, -0.615, 1.092))),
        wg_bm.verts.new(Vector((0.0, -0.635, 1.112))),
        wg_bm.verts.new(Vector((0.555, -0.615, 1.092))),
    ]
    ws_top_f = [
        wg_bm.verts.new(Vector((-0.505, -0.165, 1.518))),
        wg_bm.verts.new(Vector((0.0, -0.182, 1.536))),
        wg_bm.verts.new(Vector((0.505, -0.165, 1.518))),
    ]
    ws_bot_b = [wg_bm.verts.new(Vector((v.co.x, v.co.y + 0.008, v.co.z - 0.004))) for v in ws_bot_f]
    ws_top_b = [wg_bm.verts.new(Vector((v.co.x, v.co.y + 0.008, v.co.z - 0.004))) for v in ws_top_f]
    for j in range(2):
        wg_bm.faces.new((ws_bot_f[j], ws_bot_f[j + 1], ws_top_f[j + 1], ws_top_f[j]))
        wg_bm.faces.new((ws_bot_b[j], ws_top_b[j], ws_top_b[j + 1], ws_bot_b[j + 1]))
    bmesh.ops.recalc_face_normals(wg_bm, faces=wg_bm.faces)
    link_mesh("Windshield_Glass", wg_bm, mats["glass"], parent=body_group)

    # Front Metallic Tubular Bumper (Bullbar / Stinger) & Aligned Trapezoidal Aluminum Skid Plate
    bump_bm = bmesh.new()
    # Angled trapezoidal skid plate wrapping cleanly from front crossmember up to main bumper bar
    skid_v = [
        bump_bm.verts.new(Vector((-0.34, -1.42, 0.36))),
        bump_bm.verts.new(Vector((0.34, -1.42, 0.36))),
        bump_bm.verts.new(Vector((0.29, -2.035, 0.578))),
        bump_bm.verts.new(Vector((-0.29, -2.035, 0.578))),
    ]
    skid_b = [bump_bm.verts.new(Vector((v.co.x, v.co.y, v.co.z - 0.026))) for v in skid_v]
    bump_bm.faces.new((skid_v[0], skid_v[1], skid_v[2], skid_v[3])).material_index = 1
    bump_bm.faces.new((skid_b[3], skid_b[2], skid_b[1], skid_b[0])).material_index = 1
    for k in range(4):
        kn = (k + 1) % 4
        bump_bm.faces.new((skid_v[k], skid_b[k], skid_b[kn], skid_v[kn])).material_index = 1
    # Raised protective skid ribs under nose
    for rx in (-0.16, 0.16):
        add_box(bump_bm, (rx, -1.73, 0.455), (0.036, 0.58, 0.016), rot_euler=(math.radians(-19.5), 0, 0), mat_index=1)

    # Lower horizontal tubular bumper bar & wrap-around side wings
    add_tube_path(
        bump_bm,
        [
            (-0.74, -1.80, 0.610),
            (-0.46, -2.02, 0.585),
            (0.0, -2.06, 0.575),
            (0.46, -2.02, 0.585),
            (0.74, -1.80, 0.610),
        ],
        radius=0.030,
        segs=6,
        mat_index=0,
    )
    # Upper trapezoid bullbar framing center grille cleanly without obstructing round headlights
    add_tube_path(
        bump_bm,
        [
            (-0.33, -2.01, 0.585),
            (-0.24, -2.04, 0.815),
            (0.24, -2.04, 0.815),
            (0.33, -2.01, 0.585),
        ],
        radius=0.025,
        segs=6,
        mat_index=0,
    )
    # Gusset struts back into front chassis horns
    for sign in (1.0, -1.0):
        add_tube_path(
            bump_bm,
            [(sign * 0.24, -2.03, 0.80), (sign * 0.27, -1.89, 0.85)],
            radius=0.020,
            segs=6,
            mat_index=0,
        )
        add_tube_path(
            bump_bm,
            [(sign * 0.34, -2.01, 0.585), (sign * 0.34, -1.68, 0.47)],
            radius=0.024,
            segs=6,
            mat_index=0,
        )

    bmesh.ops.recalc_face_normals(bump_bm, faces=bump_bm.faces)
    link_mesh(
        "Front_TubularBumper_And_SkidPlate",
        bump_bm,
        [mats["cage_metal"], mats["skid_alu"]],
        parent=body_group,
    )

    return body_group


# ---------------------------------------------------------------------------
# 2. Santo Antônio Tubular Roll Cage (Cabin + Full Rear Frame Structure)
# ---------------------------------------------------------------------------
def build_roll_cage(mats, root):
    cage_group = create_empty("RollCageGroup", (0, 0, 0), root)
    bm = bmesh.new()

    # Main B-Pillar Safety Hoop (tucked cleanly inside roof headliner & cabin walls)
    add_tube_path(
        bm,
        [
            (-0.56, 0.44, 0.44),
            (-0.54, 0.45, 1.04),
            (-0.48, 0.45, 1.465),
            (0.48, 0.45, 1.465),
            (0.54, 0.45, 1.04),
            (0.56, 0.44, 0.44),
        ],
        radius=0.024,
        segs=6,
    )
    # B-Pillar horizontal harness bar & interior diagonal
    add_tube_path(bm, [(-0.53, 0.45, 0.94), (0.53, 0.45, 0.94)], radius=0.021, segs=6)
    add_tube_path(bm, [(-0.48, 0.45, 1.45), (0.53, 0.45, 0.94)], radius=0.019, segs=6)

    # Interior A-pillar bars & roof side rails strictly INSIDE glass (y >= -0.52) & below roof (z <= 1.465)
    for sign in (1.0, -1.0):
        add_tube_path(
            bm,
            [
                (sign * 0.56, -0.52, 0.44),
                (sign * 0.51, -0.51, 1.02),
                (sign * 0.44, -0.05, 1.465),
                (sign * 0.48, 0.45, 1.465),
            ],
            radius=0.020,
            segs=6,
        )
        # Interior A-pillar upper corner brace strictly behind windshield glass (>=10 cm clearance)
        add_tube_path(
            bm,
            [(0.0, -0.05, 1.465), (sign * 0.48, -0.49, 1.02)],
            radius=0.016,
            segs=6,
        )

    # Interior roof front header crossbar & under-roof X-bracing
    add_tube_path(bm, [(-0.44, -0.05, 1.465), (0.44, -0.05, 1.465)], radius=0.020, segs=6)
    add_tube_path(bm, [(-0.44, -0.05, 1.465), (0.48, 0.45, 1.465)], radius=0.017, segs=6)
    add_tube_path(bm, [(0.44, -0.05, 1.465), (-0.48, 0.45, 1.465)], radius=0.017, segs=6)

    # Sloped Rear Fastback Cage Rails forming a flush cradle for the spare wheel
    for sign in (1.0, -1.0):
        add_tube_path(
            bm,
            [
                (sign * 0.48, 0.45, 1.465),
                (sign * 0.47, 1.18, 1.145),
                (sign * 0.46, 1.90, 0.850),
                (sign * 0.45, 1.98, 0.560),
            ],
            radius=0.025,
            segs=6,
        )
        # Lower rear side struts bracing engine bay to chassis rails
        add_tube_path(
            bm,
            [(sign * 0.52, 0.94, 0.48), (sign * 0.47, 1.18, 1.145)],
            radius=0.020,
            segs=6,
        )
        add_tube_path(
            bm,
            [(sign * 0.47, 1.18, 1.145), (sign * 0.52, 1.58, 0.62), (sign * 0.45, 1.98, 0.560)],
            radius=0.019,
            segs=6,
        )

    # Rear Cage Crossbars & Sloped Upper X-Bracing (spare tire sits flush on fastback X-brace!)
    add_tube_path(bm, [(-0.47, 1.18, 1.145), (0.47, 1.18, 1.145)], radius=0.022, segs=6)
    add_tube_path(bm, [(-0.46, 1.90, 0.850), (0.46, 1.90, 0.850)], radius=0.023, segs=6)

    # Upper fastback X-brace (between roof hoop y=0.45 and mid-bay bar y=1.18)
    add_tube_path(bm, [(-0.48, 0.45, 1.465), (0.47, 1.18, 1.145)], radius=0.019, segs=6)
    add_tube_path(bm, [(0.48, 0.45, 1.465), (-0.47, 1.18, 1.145)], radius=0.019, segs=6)

    # Rear tail bay X-brace (between mid-bay y=1.18 and tail bar y=1.90)
    add_tube_path(bm, [(-0.47, 1.18, 1.145), (0.46, 1.90, 0.850)], radius=0.018, segs=6)
    add_tube_path(bm, [(0.47, 1.18, 1.145), (-0.46, 1.90, 0.850)], radius=0.018, segs=6)

    # Rear Fascia Cross X-Brace & Lower Tubular Rear Bumper
    add_tube_path(
        bm,
        [(-0.56, 1.94, 0.56), (-0.45, 2.00, 0.56), (0.45, 2.00, 0.56), (0.56, 1.94, 0.56)],
        radius=0.026,
        segs=6,
    )
    add_tube_path(bm, [(-0.46, 1.90, 0.850), (0.45, 1.98, 0.560)], radius=0.019, segs=6)
    add_tube_path(bm, [(0.46, 1.90, 0.850), (-0.45, 1.98, 0.560)], radius=0.019, segs=6)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    link_mesh("RollCage_SantoAntonio", bm, mats["cage_metal"], parent=cage_group)
    return cage_group


# ---------------------------------------------------------------------------
# 3. Open Cabin Interior: Tub, Dashboard, Bucket Seats & Steering Wheel
# ---------------------------------------------------------------------------
def build_interior(mats, root):
    int_group = create_empty("InteriorGroup", (0, 0, 0), root)

    cab_bm = bmesh.new()
    # Floor pan & rear firewall bulkhead behind seats
    add_box(cab_bm, (0.0, -0.08, 0.39), (1.30, 1.32, 0.045), mat_index=0)
    add_box(cab_bm, (0.0, 0.50, 0.68), (1.26, 0.055, 0.56), mat_index=0)
    # Front firewall bulkhead & center tunnel
    add_box(cab_bm, (0.0, -0.68, 0.68), (1.24, 0.06, 0.58), mat_index=0)
    add_box(cab_bm, (0.0, -0.10, 0.48), (0.20, 1.12, 0.16), mat_index=0)

    # Faceted Off-Road Dashboard + Instrument Binnacle + Passenger Grab Bar
    add_box(cab_bm, (0.0, -0.52, 0.96), (1.24, 0.28, 0.18), mat_index=0)
    add_box(cab_bm, (0.34, -0.46, 1.07), (0.34, 0.18, 0.09), mat_index=1)

    # Two Sport Bucket Seats (dark gray shell + charcoal bolsters & headrests)
    for sx in (-0.34, 0.34):
        # Seat cushion
        add_box(cab_bm, (sx, -0.02, 0.50), (0.42, 0.46, 0.10), rot_euler=(math.radians(6), 0, 0), mat_index=0)
        # Side thigh bolsters
        for bx in (-0.19, 0.19):
            add_box(cab_bm, (sx + bx, -0.02, 0.54), (0.07, 0.44, 0.12), mat_index=1)
        # Reined backrest + upper shoulder wings + integrated headrest
        add_box(cab_bm, (sx, 0.23, 0.80), (0.40, 0.10, 0.52), rot_euler=(math.radians(-16), 0, 0), mat_index=0)
        for bx in (-0.18, 0.18):
            add_box(cab_bm, (sx + bx, 0.21, 0.82), (0.07, 0.14, 0.48), rot_euler=(math.radians(-16), 0, 0), mat_index=1)
        add_box(cab_bm, (sx, 0.31, 1.12), (0.22, 0.085, 0.16), rot_euler=(math.radians(-12), 0, 0), mat_index=1)

    bmesh.ops.recalc_face_normals(cab_bm, faces=cab_bm.faces)
    link_mesh("Cabin_Seats_And_Dash", cab_bm, [mats["interior"], mats["seat_bolster"]], parent=int_group)

    # Off-road sequential shifter handle
    sh_bm = bmesh.new()
    add_box(sh_bm, (0.0, -0.20, 0.64), (0.026, 0.026, 0.22), rot_euler=(math.radians(-14), 0, 0), mat_index=0)
    bmesh.ops.recalc_face_normals(sh_bm, faces=sh_bm.faces)
    link_mesh("Baja_Shifter", sh_bm, mats["cast_alu"], parent=int_group)

    # Steerable Off-Road Steering Wheel (matches Classic Racing/Hatch 2.0T SteeringWheelPivot rig)
    sw_pivot = create_empty("SteeringWheelPivot", (0.34, -0.34, 0.99), int_group)
    sw_pivot.rotation_euler = Euler((math.radians(70), 0, 0), "XYZ")

    col_bm = bmesh.new()
    bmesh.ops.create_cone(col_bm, cap_ends=True, segments=6, radius1=0.026, radius2=0.024, depth=0.22)
    bmesh.ops.translate(col_bm, vec=(0, 0, -0.11), verts=col_bm.verts)
    link_mesh("Steering_Column", col_bm, mats["trim_dark"], parent=sw_pivot)

    rim_bm = bmesh.new()
    segs = 12
    r_major, r_minor = 0.165, 0.017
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
# 4. Underbody Chassis Rails & Exposed Mid-Rear V8 Engine + Dual Exhausts
# ---------------------------------------------------------------------------
def build_chassis_and_rear_engine(mats, root):
    mech_group = create_empty("MechanicsGroup", (0, 0, 0), root)

    # Heavy tubular / boxed Buggy Off-Road V8 ladder chassis rails
    ch_bm = bmesh.new()
    for rx in (-0.36, 0.36):
        add_box(ch_bm, (rx, 0.08, 0.40), (0.075, 3.62, 0.095), mat_index=0)
    for cy, cz, cw in [(-1.68, 0.48, 0.78), (-1.32, 0.44, 0.88), (0.68, 0.46, 1.04), (1.32, 0.46, 0.92), (1.88, 0.56, 0.96)]:
        add_box(ch_bm, (0.0, cy, cz), (cw, 0.065, 0.11), mat_index=0)
    bmesh.ops.recalc_face_normals(ch_bm, faces=ch_bm.faces)
    link_mesh("Chassis_Frame", ch_bm, mats["chassis"], parent=mech_group)

    # Exposed Mid-Rear V8/Boxer Engine visible inside rear open cage (y ~ 1.10..1.88)
    eng_pivot = create_empty("EngineAssembly", (0.0, 1.30, 0.72), mech_group)

    ebm = bmesh.new()
    # Main engine block & sump visible from rear & top
    add_box(ebm, (0.0, 0.0, 0.0), (0.34, 0.56, 0.28), mat_index=0)
    add_box(ebm, (0.0, 0.0, -0.17), (0.28, 0.48, 0.10), mat_index=0)
    # Angled cylinder banks (V8 / boxer wide layout)
    for sign in (1.0, -1.0):
        add_box(ebm, (sign * 0.20, 0.0, 0.12), (0.18, 0.52, 0.14), rot_euler=(0, math.radians(sign * 42), 0), mat_index=0)
    # Exposed rear transaxle / gearbox housing (clearly visible in VISÃO TRASEIRA)
    add_box(ebm, (0.0, 0.42, -0.05), (0.26, 0.30, 0.24), mat_index=0)
    add_box(ebm, (0.0, 0.56, -0.06), (0.18, 0.14, 0.16), mat_index=0)
    bmesh.ops.recalc_face_normals(ebm, faces=ebm.faces)
    link_mesh("RearEngine_BlockAndTransaxle", ebm, mats["cast_alu"], parent=eng_pivot)

    # Stepped Valve Covers
    vbm = bmesh.new()
    for sign in (1.0, -1.0):
        add_box(vbm, (sign * 0.26, 0.0, 0.18), (0.16, 0.48, 0.075), rot_euler=(0, math.radians(sign * 42), 0), mat_index=0)
    bmesh.ops.recalc_face_normals(vbm, faces=vbm.faces)
    link_mesh("RearEngine_ValveCovers", vbm, mats["valve_cover"], parent=eng_pivot)

    # Upper Intake Plenum, Air Filter Box & High Snorkel Pipe (visible along left rear cage bar)
    ibm = bmesh.new()
    add_box(ibm, (0.0, -0.02, 0.22), (0.28, 0.42, 0.11), mat_index=0)
    # Ribbed top intake filter housing
    add_box(ibm, (0.0, 0.02, 0.32), (0.26, 0.26, 0.095), mat_index=1)
    # Snorkel intake tube curving up along driver-side rear roll-cage rail
    add_tube_path(
        ibm,
        [
            (0.12, -0.06, 0.32),
            (0.36, -0.22, 0.42),
            (0.46, -0.44, 0.64),
            (0.48, -0.62, 0.84),
        ],
        radius=0.028,
        segs=6,
        mat_index=0,
    )
    bmesh.ops.recalc_face_normals(ibm, faces=ibm.faces)
    link_mesh("RearEngine_IntakeAndSnorkel", ibm, [mats["cast_alu"], mats["trim_dark"]], parent=eng_pivot)

    # Dual Exhaust Headers + Twin Large Rear Mufflers & Tailpipes
    ex_bm = bmesh.new()
    for sign in (1.0, -1.0):
        for hy in (1.10, 1.24, 1.38):
            add_tube_path(
                ex_bm,
                [
                    (sign * 0.26, hy, 0.78),
                    (sign * 0.38, hy + 0.04, 0.68),
                    (sign * 0.42, 1.46, 0.64),
                ],
                radius=0.020,
                segs=6,
                mat_index=0,
            )
        # Rear exhaust collector pipe & tailpipe exit
        add_tube_path(
            ex_bm,
            [
                (sign * 0.42, 1.46, 0.64),
                (sign * 0.54, 1.62, 0.65),
                (sign * 0.56, 2.02, 0.64),
            ],
            radius=0.030,
            segs=8,
            mat_index=0,
        )
        # Cylindrical off-road muffler canister visible in side & rear isometric views
        muf = bmesh.ops.create_cone(ex_bm, cap_ends=True, segments=10, radius1=0.068, radius2=0.068, depth=0.34)
        bmesh.ops.rotate(ex_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=muf["verts"])
        bmesh.ops.translate(ex_bm, vec=(sign * 0.55, 1.76, 0.65), verts=muf["verts"])
        # Flared stainless steel tailpipe collar tip at (sign*0.56, 2.02, 0.64)
        tip = bmesh.ops.create_cone(ex_bm, cap_ends=True, segments=10, radius1=0.036, radius2=0.039, depth=0.085)
        bmesh.ops.rotate(ex_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=tip["verts"])
        bmesh.ops.translate(ex_bm, vec=(sign * 0.56, 2.00, 0.64), verts=tip["verts"])

    bmesh.ops.recalc_face_normals(ex_bm, faces=ex_bm.faces)
    link_mesh("Exhaust_Headers_And_DualPipes", ex_bm, mats["exhaust_steel"], parent=mech_group)

    # Dark inner exhaust tip bores
    ex_bore_bm = bmesh.new()
    for sign in (1.0, -1.0):
        bore = bmesh.ops.create_cone(ex_bore_bm, cap_ends=True, segments=10, radius1=0.027, radius2=0.027, depth=0.016)
        bmesh.ops.rotate(ex_bore_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"), verts=bore["verts"])
        bmesh.ops.translate(ex_bore_bm, vec=(sign * 0.56, 2.038, 0.64), verts=bore["verts"])
    bmesh.ops.recalc_face_normals(ex_bore_bm, faces=ex_bore_bm.faces)
    link_mesh("Exhaust_TipBores", ex_bore_bm, mats["trim_dark"], parent=mech_group)

    return mech_group


# ---------------------------------------------------------------------------
# 5. Embedded Front Round Headlights (Chrome Bezel + Warm Lens) & Vertical Taillights
# ---------------------------------------------------------------------------
def build_lights(mats, body_group):
    cup_bm = bmesh.new()
    chrome_bm = bmesh.new()
    hl_bm = bmesh.new()
    rake_m = Matrix.Rotation(math.radians(-8.8), 3, "X")

    for sign in (1.0, -1.0):
        hx = sign * 0.368
        hy = -1.912
        hz = 0.750
        # Recessed dark headlight bucket cup
        cup = bmesh.ops.create_cone(cup_bm, cap_ends=True, segments=14, radius1=0.072, radius2=0.070, depth=0.036)
        bmesh.ops.rotate(cup_bm, cent=(0, 0, 0), matrix=rake_m @ Matrix.Rotation(math.radians(90), 3, "X"), verts=cup["verts"])
        bmesh.ops.translate(cup_bm, vec=(hx, hy + 0.008, hz), verts=cup["verts"])

        # Chrome outer ring bezel (hollow beveled ring around warm lens)
        r_out, r_in = 0.069, 0.052
        ring_prof = [(-0.016, r_out), (0.006, r_out), (0.006, r_in), (-0.016, r_in)]
        rings = []
        for i in range(14):
            a = (2.0 * math.pi * i) / 14
            ca, sa = math.cos(a), math.sin(a)
            pts = []
            for py, pr in ring_prof:
                v = rake_m @ Vector((pr * ca, py, pr * sa))
                pts.append(chrome_bm.verts.new(Vector((hx, hy, hz)) + v))
            rings.append(pts)
        for i in range(14):
            inext = (i + 1) % 14
            for j in range(4):
                jn = (j + 1) % 4
                chrome_bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jn], rings[i][jn]))

        # Warm-white emissive glass lens inside chrome bezel
        lens = bmesh.ops.create_cone(hl_bm, cap_ends=True, segments=14, radius1=0.052, radius2=0.049, depth=0.018)
        bmesh.ops.rotate(hl_bm, cent=(0, 0, 0), matrix=rake_m @ Matrix.Rotation(math.radians(90), 3, "X"), verts=lens["verts"])
        bmesh.ops.translate(hl_bm, vec=(hx, hy - 0.012, hz), verts=lens["verts"])

    bmesh.ops.recalc_face_normals(cup_bm, faces=cup_bm.faces)
    bmesh.ops.recalc_face_normals(chrome_bm, faces=chrome_bm.faces)
    bmesh.ops.recalc_face_normals(hl_bm, faces=hl_bm.faces)
    link_mesh("Headlight_Bezels", cup_bm, mats["trim_dark"], parent=body_group)
    link_mesh("Headlight_ChromeRings", chrome_bm, mats["chrome"], parent=body_group)
    link_mesh("HeadlightLamps", hl_bm, mats["headlight_lamp"], parent=body_group)

    # Vertical rectangular emissive red taillights at outer rear body corners
    tl_bm = bmesh.new()
    for sign in (1.0, -1.0):
        add_box(tl_bm, (sign * 0.578, 1.968, 0.815), (0.060, 0.018, 0.126), mat_index=0)
    bmesh.ops.recalc_face_normals(tl_bm, faces=tl_bm.faces)
    link_mesh("TaillightLamps", tl_bm, mats["taillight_lamp"], parent=body_group)


# ---------------------------------------------------------------------------
# 6. Mud-Terrain Off-Road Wheel & Sporty Beadlock Rim Builder (Centered Pivot)
# ---------------------------------------------------------------------------
def _add_tapered_spoke(bm, ang, x_hub, r_hub, x_rim, r_rim, tx0=0.015, tw0=0.024, tx1=0.013, tw1=0.018):
    """Build a tapered concave 3D spoke prism connecting recessed hub to outer beadlock lip."""
    ca, sa = math.cos(ang), math.sin(ang)
    # Local basis: radial (0, ca, sa), tangent (0, -sa, ca), axial (1, 0, 0)
    def pt(px, pr, t_off):
        return Vector((px, pr * ca - t_off * sa, pr * sa + t_off * ca))

    v_in = [
        bm.verts.new(pt(x_hub - tx0, r_hub, -tw0)),
        bm.verts.new(pt(x_hub + tx0, r_hub, -tw0)),
        bm.verts.new(pt(x_hub + tx0, r_hub, tw0)),
        bm.verts.new(pt(x_hub - tx0, r_hub, tw0)),
    ]
    v_out = [
        bm.verts.new(pt(x_rim - tx1, r_rim, -tw1)),
        bm.verts.new(pt(x_rim + tx1, r_rim, -tw1)),
        bm.verts.new(pt(x_rim + tx1, r_rim, tw1)),
        bm.verts.new(pt(x_rim - tx1, r_rim, tw1)),
    ]
    for k in range(4):
        kn = (k + 1) % 4
        bm.faces.new((v_in[k], v_in[kn], v_out[kn], v_out[k]))
    bm.faces.new((v_in[3], v_in[2], v_in[1], v_in[0]))
    bm.faces.new((v_out[0], v_out[1], v_out[2], v_out[3]))


def create_baja_wheel(
    name,
    mats,
    parent,
    radius=0.42,
    width=0.33,
    is_left=True,
    include_rotor=True,
    radial_segs=24,
    tread_lugs=24,
):
    """Create a centered wheel pivot with 24-seg beveled off-road tire, concave 6-spoke graphite beadlock rim & visible brake disc."""
    sign = 1.0 if is_left else -1.0
    wheel_spin = create_empty(name, (0, 0, 0), parent)

    hw = width * 0.5
    # Max tread lug protrusion strictly <= 3% of tire radius (0.028 * radius) to avoid cogwheel teeth
    lug_h = radius * 0.028
    r_carcass = radius - lug_h
    r_chamfer = r_carcass - radius * 0.032
    r_sidewall = r_carcass - radius * 0.125
    r_rim = min(0.215, radius * 0.52)
    r_bead = r_rim + 0.004
    r_lip_in = r_rim - 0.012

    # 1) 24-Segment Mud-Terrain Tire Carcass with Chamfered Tread Shoulders & Rounded Sidewall
    tire_bm = bmesh.new()
    prof = [
        (hw * 0.72, r_carcass),
        (hw * 0.90, r_chamfer),
        (hw * 1.00, r_sidewall),
        (hw * 0.88, r_bead),
        (hw * 0.84, r_lip_in),
        (-hw * 0.84, r_lip_in),
        (-hw * 0.88, r_bead),
        (-hw * 1.00, r_sidewall),
        (-hw * 0.90, r_chamfer),
        (-hw * 0.72, r_carcass),
    ]
    rings = []
    for i in range(radial_segs):
        a = (2.0 * math.pi * i) / radial_segs
        ca, sa = math.cos(a), math.sin(a)
        rings.append([tire_bm.verts.new(Vector((px, pr * ca, pr * sa))) for px, pr in prof])

    n_prof = len(prof)
    for i in range(radial_segs):
        inext = (i + 1) % radial_segs
        for j in range(n_prof):
            jnext = (j + 1) % n_prof
            tire_bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]))

    # Low, wide, staggered mud-terrain tread blocks (<= 3% of tire radius)
    lug_len = (2.0 * math.pi * r_carcass) / tread_lugs * 0.62
    lug_depth = lug_h + 0.004
    r_lug_mid = radius - lug_depth * 0.5
    half_step = math.pi / tread_lugs
    for i in range(tread_lugs):
        a = (2.0 * math.pi * i) / tread_lugs
        lat_sign = 1.0 if (i % 2 == 0) else -1.0
        for x_c, x_w, a_off in (
            (lat_sign * hw * 0.50, hw * 0.54, 0.0),
            (-lat_sign * hw * 0.24, hw * 0.50, half_step),
        ):
            res = bmesh.ops.create_cube(tire_bm, size=1.0)
            bmesh.ops.scale(tire_bm, vec=(x_w, lug_len, lug_depth), verts=res["verts"])
            bmesh.ops.translate(tire_bm, vec=(x_c, 0.0, r_lug_mid), verts=res["verts"])
            bmesh.ops.rotate(
                tire_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(a + a_off, 3, "X"), verts=res["verts"]
            )

    bmesh.ops.recalc_face_normals(tire_bm, faces=tire_bm.faces)
    link_mesh(name + "_MudTire", tire_bm, mats["rubber"], parent=wheel_spin)

    # 2) Hollow Open Inner Wheel Barrel + Center Cap Medallion / Brake Rotor Hat (keeps brake disc visible!)
    dark_bm = bmesh.new()
    bar_segs = 24
    r_bar_out = r_rim - 0.002
    r_bar_in = r_rim - 0.018
    x_bar_out = sign * (hw * 0.68)
    x_bar_in = -sign * (hw * 0.74)
    bar_prof = [
        (x_bar_out, r_bar_out),
        (x_bar_out, r_bar_in),
        (x_bar_in, r_bar_in),
        (x_bar_in, r_bar_out),
    ]
    b_rings = []
    for i in range(bar_segs):
        a = (2.0 * math.pi * i) / bar_segs
        ca, sa = math.cos(a), math.sin(a)
        b_rings.append([dark_bm.verts.new(Vector((px, pr * ca, pr * sa))) for px, pr in bar_prof])
    for i in range(bar_segs):
        inext = (i + 1) % bar_segs
        for j in range(4):
            jnext = (j + 1) % 4
            dark_bm.faces.new((b_rings[i][j], b_rings[inext][j], b_rings[inext][jnext], b_rings[i][jnext]))

    x_hub = sign * (hw * 0.32)
    # Recessed center cap medallion
    med = bmesh.ops.create_cone(
        dark_bm, cap_ends=True, segments=12, radius1=r_rim * 0.145, radius2=r_rim * 0.135, depth=0.016
    )
    bmesh.ops.rotate(dark_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=med["verts"])
    bmesh.ops.translate(dark_bm, vec=(x_hub + sign * 0.028, 0, 0), verts=med["verts"])

    if include_rotor:
        x_rotor = sign * (hw * 0.08)
        r_rotor = r_rim * 0.79
        hat = bmesh.ops.create_cone(
            dark_bm, cap_ends=True, segments=16, radius1=r_rotor * 0.48, radius2=r_rotor * 0.46, depth=0.025
        )
        bmesh.ops.rotate(dark_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=hat["verts"])
        bmesh.ops.translate(dark_bm, vec=(x_rotor, 0, 0), verts=hat["verts"])

    bmesh.ops.recalc_face_normals(dark_bm, faces=dark_bm.faces)
    link_mesh(name + "_WheelDish", dark_bm, mats["wheel_dark"], parent=wheel_spin)

    # 3) Detailed Outer Beadlock Ring + Concave 6-Spoke Metallic Graphite Star + Recessed Center Hub
    rim_bm = bmesh.new()
    ring_segs = 24
    r_outer = r_rim + 0.011
    r_clamp = r_rim - 0.008
    r_inner = r_rim - 0.036
    x_lip = sign * (hw * 0.88)
    x_face = sign * (hw * 0.85)
    x_step = sign * (hw * 0.76)
    x_back = sign * (hw * 0.62)
    ring_prof = [
        (x_lip, r_outer),
        (x_face, r_clamp),
        (x_step, r_clamp),
        (x_step, r_inner),
        (x_back, r_inner),
        (x_back, r_outer),
    ]
    r_rings = []
    for i in range(ring_segs):
        a = (2.0 * math.pi * i) / ring_segs
        ca, sa = math.cos(a), math.sin(a)
        r_rings.append([rim_bm.verts.new(Vector((px, pr * ca, pr * sa))) for px, pr in ring_prof])
    for i in range(ring_segs):
        inext = (i + 1) % ring_segs
        for j in range(len(ring_prof)):
            jnext = (j + 1) % len(ring_prof)
            rim_bm.faces.new((r_rings[i][j], r_rings[inext][j], r_rings[inext][jnext], r_rings[i][jnext]))

    # 6 Concave Spokes sloping inward from outer beadlock ring (x_rim_attach) to recessed center hub (x_hub)
    x_rim_attach = sign * (hw * 0.73)
    r_hub_attach = r_rim * 0.24
    r_rim_attach = r_inner + 0.008
    for s in range(6):
        ang = (2.0 * math.pi * s) / 6.0
        _add_tapered_spoke(
            rim_bm,
            ang,
            x_hub=x_hub,
            r_hub=r_hub_attach,
            x_rim=x_rim_attach,
            r_rim=r_rim_attach,
            tx0=0.015,
            tw0=0.023,
            tx1=0.012,
            tw1=0.018,
        )

    # Recessed center hub barrel
    cap = bmesh.ops.create_cone(
        rim_bm, cap_ends=True, segments=12, radius1=r_rim * 0.31, radius2=r_rim * 0.24, depth=0.044
    )
    bmesh.ops.rotate(rim_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90 * sign), 3, "Y"), verts=cap["verts"])
    bmesh.ops.translate(rim_bm, vec=(x_hub + sign * 0.008, 0, 0), verts=cap["verts"])

    bmesh.ops.recalc_face_normals(rim_bm, faces=rim_bm.faces)
    link_mesh(name + "_BeadlockRim", rim_bm, mats["wheel_alloy"], parent=wheel_spin)

    # 4) 12 Perimeter Chrome Beadlock Bolts + 6 Center Hub Lug Nuts
    bolt_bm = bmesh.new()
    for b in range(12):
        ang = (2.0 * math.pi * b) / 12.0
        st = bmesh.ops.create_cone(bolt_bm, cap_ends=True, segments=6, radius1=0.009, radius2=0.007, depth=0.014)
        bmesh.ops.rotate(bolt_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90 * sign), 3, "Y"), verts=st["verts"])
        bmesh.ops.translate(
            bolt_bm,
            vec=(x_face + sign * 0.005, (r_rim - 0.016) * math.cos(ang), (r_rim - 0.016) * math.sin(ang)),
            verts=st["verts"],
        )
    for b in range(6):
        ang = (2.0 * math.pi * (b + 0.5)) / 6.0
        lug = bmesh.ops.create_cone(bolt_bm, cap_ends=True, segments=6, radius1=0.008, radius2=0.006, depth=0.014)
        bmesh.ops.rotate(bolt_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90 * sign), 3, "Y"), verts=lug["verts"])
        bmesh.ops.translate(
            bolt_bm,
            vec=(x_hub + sign * 0.025, (r_rim * 0.20) * math.cos(ang), (r_rim * 0.20) * math.sin(ang)),
            verts=lug["verts"],
        )
    bmesh.ops.recalc_face_normals(bolt_bm, faces=bolt_bm.faces)
    link_mesh(name + "_BeadlockBolts", bolt_bm, mats["chrome"], parent=wheel_spin)

    # 5) Visible Metallic Brake Disc Rotor behind the 6 open spoke windows
    if include_rotor:
        rot_bm = bmesh.new()
        x_rotor = sign * (hw * 0.08)
        r_rotor = r_rim * 0.79
        rot = bmesh.ops.create_cone(rot_bm, cap_ends=True, segments=16, radius1=r_rotor, radius2=r_rotor, depth=0.018)
        bmesh.ops.rotate(rot_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"), verts=rot["verts"])
        bmesh.ops.translate(rot_bm, vec=(x_rotor, 0, 0), verts=rot["verts"])
        bmesh.ops.recalc_face_normals(rot_bm, faces=rot_bm.faces)
        link_mesh(name + "_BrakeRotor", rot_bm, mats["brake_rotor"], parent=wheel_spin)

    return wheel_spin


# ---------------------------------------------------------------------------
# 7. Angled Rear Spare Wheel Resting on Fastback Roll Cage
# ---------------------------------------------------------------------------
def build_spare_wheel(mats, cage_group):
    # Seated flush directly onto sloped fastback X-brace & mid-bay crossbar (below roofline z=1.575!)
    spare_anchor = create_empty("SpareWheel_Anchor", (0.0, 1.10, 1.295), cage_group)
    # Tilt -23.5 deg around X matching the rear fastback slope cleanly
    spare_anchor.rotation_euler = Euler((math.radians(-23.5), 0.0, 0.0), "XYZ")

    spare_tilt = create_empty("SpareWheel_Tilt", (0, 0, 0), spare_anchor)
    # Rotate -90 deg around Y so local +X (outer wheel face) aligns with parent +Z
    spare_tilt.rotation_euler = Euler((0.0, math.radians(-90.0), 0.0), "XYZ")

    create_baja_wheel(
        "SpareWheel",
        mats,
        spare_tilt,
        radius=0.36,
        width=0.25,
        is_left=True,
        include_rotor=False,
        radial_segs=24,
        tread_lugs=24,
    )

    # Retaining Y-strap / center hub bracket clamping spare wheel flush to fastback cage
    mt_bm = bmesh.new()
    add_tube_path(mt_bm, [(-0.22, 0.86, 1.28), (0.0, 1.14, 1.41), (0.22, 0.86, 1.28)], radius=0.017, segs=5)
    add_tube_path(mt_bm, [(0.0, 1.04, 1.18), (0.0, 1.15, 1.42)], radius=0.021, segs=6)
    bmesh.ops.recalc_face_normals(mt_bm, faces=mt_bm.faces)
    link_mesh("SpareWheel_MountBracket", mt_bm, mats["cage_metal"], parent=cage_group)


# ---------------------------------------------------------------------------
# 8. Double Wishbone Suspension, Coilover Shocks & 4 Off-Road Wheels
# ---------------------------------------------------------------------------
def build_suspension_and_wheels(mats, root):
    susp_group = create_empty("SuspensionAndWheels", (0, 0, 0), root)

    # Front Independent Double-Wishbone Suspension + Coilovers + Steer Knuckles
    for tag, sign in [("FL", 1.0), ("FR", -1.0)]:
        susp_travel = create_empty(
            f"Suspension_{tag}", (sign * WHEEL_TRACK_FRONT, WHEEL_FRONT_Y, WHEEL_RADIUS_F), susp_group
        )

        # Upper & Lower Triangular Wishbone A-Arms + Upright + Shock Strut Body
        arm_bm = bmesh.new()
        in_x = -sign * 0.58  # Chassis rail attachment offset relative to wheel center
        hub_x = -sign * 0.12
        # Lower triangular A-arm (front leg, rear leg, outer apex)
        add_tube_path(arm_bm, [(in_x, -0.15, -0.02), (hub_x, 0.0, -0.07), (in_x, 0.15, -0.02)], radius=0.018, segs=5, mat_index=0)
        # Upper triangular A-arm
        add_tube_path(arm_bm, [(in_x, -0.12, 0.15), (hub_x, 0.0, 0.09), (in_x, 0.12, 0.15)], radius=0.016, segs=5, mat_index=0)
        # Vertical hub upright connecting upper & lower ball joints
        add_tube_path(arm_bm, [(hub_x, 0.0, -0.08), (hub_x, 0.0, 0.10)], radius=0.022, segs=6, mat_index=0)
        # Angled long-travel coilover shock damper tube (lower A-arm -> shock tower)
        add_tube_path(arm_bm, [(-sign * 0.28, 0.0, -0.04), (-sign * 0.50, 0.0, 0.44)], radius=0.022, segs=6, mat_index=1)
        bmesh.ops.recalc_face_normals(arm_bm, faces=arm_bm.faces)
        link_mesh(f"ControlArms_{tag}", arm_bm, [mats["chassis"], mats["skid_alu"]], parent=susp_travel)

        # True 3D Helical Coilover Spring + Perch Collars wrapped around front shock shaft
        coil_bm = bmesh.new()
        p0 = Vector((-sign * 0.28, 0.0, -0.04))
        p1 = Vector((-sign * 0.50, 0.0, 0.44))
        shock_dir = (p1 - p0).normalized()
        shock_quat = shock_dir.to_track_quat("Z", "Y")
        u_vec = shock_quat @ Vector((1.0, 0.0, 0.0))
        v_vec = shock_quat @ Vector((0.0, 1.0, 0.0))
        helix_pts = []
        steps = 44
        turns = 5.5
        for k in range(steps + 1):
            frac = k / steps
            t = 0.22 + frac * 0.62
            ang = 2.0 * math.pi * turns * frac
            center = p0.lerp(p1, t)
            helix_pts.append(center + (u_vec * math.cos(ang) + v_vec * math.sin(ang)) * 0.040)
        add_tube_path(coil_bm, helix_pts, radius=0.0085, segs=5, mat_index=0, cap_ends=True)
        for t_collar in (0.21, 0.85):
            collar = bmesh.ops.create_cone(coil_bm, cap_ends=True, segments=10, radius1=0.046, radius2=0.046, depth=0.016)
            bmesh.ops.rotate(coil_bm, cent=(0, 0, 0), matrix=shock_quat.to_matrix(), verts=collar["verts"])
            bmesh.ops.translate(coil_bm, vec=p0.lerp(p1, t_collar), verts=collar["verts"])
            for v in collar["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
        bmesh.ops.recalc_face_normals(coil_bm, faces=coil_bm.faces)
        link_mesh(f"CoilSpring_{tag}", coil_bm, [mats["coil_spring"], mats["skid_alu"]], parent=susp_travel)

        # Steer Knuckle -> Brake Caliper + Centered Mud-Terrain Wheel
        steer_knuckle = create_empty(f"SteerKnuckle_{tag}", (0, 0, 0), susp_travel)

        cal_bm = bmesh.new()
        add_box(cal_bm, (sign * 0.013, 0.125, 0.025), (0.044, 0.078, 0.112), mat_index=0)
        bmesh.ops.recalc_face_normals(cal_bm, faces=cal_bm.faces)
        link_mesh(f"BrakeCaliper_{tag}", cal_bm, mats["caliper_red"], parent=steer_knuckle)

        create_baja_wheel(
            f"Wheel_{tag}",
            mats,
            steer_knuckle,
            radius=WHEEL_RADIUS_F,
            width=0.33,
            is_left=(sign > 0),
            include_rotor=True,
        )

    # Rear Axle Crossmember + Double Wishbone / Trailing Links + Long-Travel Coilovers
    rear_ax_pivot = create_empty("RearAxleAssembly", (0, WHEEL_REAR_Y, WHEEL_RADIUS_R), susp_group)
    ax_bm = bmesh.new()
    # Rear CV half-shafts & differential carrier housing
    diff = bmesh.ops.create_cube(ax_bm, size=1.0)
    bmesh.ops.scale(ax_bm, vec=(0.24, 0.20, 0.18), verts=diff["verts"])
    bmesh.ops.translate(ax_bm, vec=(0.0, 0.0, 0.08), verts=diff["verts"])
    for sign in (1.0, -1.0):
        add_tube_path(ax_bm, [(sign * 0.10, 0.0, 0.08), (sign * 0.84, 0.0, 0.0)], radius=0.022, segs=6, mat_index=0)
    bmesh.ops.recalc_face_normals(ax_bm, faces=ax_bm.faces)
    link_mesh("Rear_DrivetrainHalfShafts", ax_bm, mats["chassis"], parent=rear_ax_pivot)

    for tag, sign in [("RL", 1.0), ("RR", -1.0)]:
        susp_rear = create_empty(
            f"Suspension_{tag}", (sign * WHEEL_TRACK_REAR, WHEEL_REAR_Y, WHEEL_RADIUS_R), susp_group
        )

        rarm_bm = bmesh.new()
        in_x = -sign * 0.62
        hub_x = -sign * 0.12
        # Rear lower & upper wishbones + forward trailing link
        add_tube_path(rarm_bm, [(in_x, -0.14, 0.02), (hub_x, 0.0, -0.06), (in_x, 0.14, 0.02)], radius=0.019, segs=5, mat_index=0)
        add_tube_path(rarm_bm, [(in_x, -0.10, 0.18), (hub_x, 0.0, 0.09), (in_x, 0.10, 0.18)], radius=0.016, segs=5, mat_index=0)
        add_tube_path(rarm_bm, [(-sign * 0.42, -0.44, 0.05), (hub_x, 0.0, -0.04)], radius=0.022, segs=6, mat_index=0)
        # Long-travel rear shock absorber angling up to rear roll-cage tower
        add_tube_path(rarm_bm, [(-sign * 0.28, -0.02, -0.02), (-sign * 0.48, -0.06, 0.54)], radius=0.024, segs=6, mat_index=1)
        bmesh.ops.recalc_face_normals(rarm_bm, faces=rarm_bm.faces)
        link_mesh(f"ControlArms_{tag}", rarm_bm, [mats["chassis"], mats["skid_alu"]], parent=susp_rear)

        rcoil_bm = bmesh.new()
        rp0 = Vector((-sign * 0.28, -0.02, -0.02))
        rp1 = Vector((-sign * 0.48, -0.06, 0.54))
        rdir = (rp1 - rp0).normalized()
        rquat = rdir.to_track_quat("Z", "Y")
        ru = rquat @ Vector((1.0, 0.0, 0.0))
        rv = rquat @ Vector((0.0, 1.0, 0.0))
        rhelix_pts = []
        r_steps = 48
        r_turns = 6.0
        for k in range(r_steps + 1):
            frac = k / r_steps
            t = 0.18 + frac * 0.66
            ang = 2.0 * math.pi * r_turns * frac
            center = rp0.lerp(rp1, t)
            rhelix_pts.append(center + (ru * math.cos(ang) + rv * math.sin(ang)) * 0.044)
        add_tube_path(rcoil_bm, rhelix_pts, radius=0.009, segs=5, mat_index=0, cap_ends=True)
        for t_collar in (0.17, 0.85):
            collar = bmesh.ops.create_cone(rcoil_bm, cap_ends=True, segments=10, radius1=0.050, radius2=0.050, depth=0.018)
            bmesh.ops.rotate(rcoil_bm, cent=(0, 0, 0), matrix=rquat.to_matrix(), verts=collar["verts"])
            bmesh.ops.translate(rcoil_bm, vec=rp0.lerp(rp1, t_collar), verts=collar["verts"])
            for v in collar["verts"]:
                for f in v.link_faces:
                    f.material_index = 1
        bmesh.ops.recalc_face_normals(rcoil_bm, faces=rcoil_bm.faces)
        link_mesh(f"CoilSpring_{tag}", rcoil_bm, [mats["coil_spring"], mats["skid_alu"]], parent=susp_rear)

        cal_bm = bmesh.new()
        add_box(cal_bm, (sign * 0.014, -0.125, 0.025), (0.044, 0.078, 0.112), mat_index=0)
        bmesh.ops.recalc_face_normals(cal_bm, faces=cal_bm.faces)
        link_mesh(f"BrakeCaliper_{tag}", cal_bm, mats["caliper_red"], parent=susp_rear)

        create_baja_wheel(
            f"Wheel_{tag}",
            mats,
            susp_rear,
            radius=WHEEL_RADIUS_R,
            width=0.35,
            is_left=(sign > 0),
            include_rotor=True,
        )

    return susp_group


# ---------------------------------------------------------------------------
# 9. Studio Preview Lighting & Camera Setup (Front/Rear/Side/Top Validation)
# ---------------------------------------------------------------------------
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

    add_area_light("Key_Overhead", (0.0, -0.4, 5.4), (0, 0, 0.7), 540, 6.5, (1.0, 0.98, 0.96))
    add_area_light("Key_FrontLeft", (5.2, -5.0, 2.8), (0, -0.2, 0.65), 540, 4.4, (1.0, 0.97, 0.94))
    add_area_light("Fill_FrontRight", (-5.2, -4.6, 2.5), (0, -0.2, 0.65), 420, 4.6, (0.94, 0.97, 1.0))
    add_area_light("Rim_RearRight", (-4.8, 5.0, 2.8), (0, 0.2, 0.72), 480, 4.4, (0.94, 0.97, 1.0))
    add_area_light("Fill_RearLeft", (4.8, 4.8, 2.6), (0, 0.2, 0.70), 420, 4.4, (1.0, 0.97, 0.94))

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
    car_root = create_empty("BajaBuggy_Root", (0, 0, 0))

    body_group = build_body_and_panels(mats, car_root)
    build_lights(mats, body_group)
    cage_group = build_roll_cage(mats, car_root)
    build_spare_wheel(mats, cage_group)
    build_interior(mats, car_root)
    build_chassis_and_rear_engine(mats, car_root)
    build_suspension_and_wheels(mats, car_root)

    total_verts = 0
    total_faces = 0
    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            total_verts += len(obj.data.vertices)
            total_faces += len(obj.data.polygons)
            total_tris += sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(f"BAJA_STATS verts={total_verts} faces={total_faces} est_tris={total_tris}")

    os.makedirs("public/models", exist_ok=True)
    os.makedirs("godot_project/assets", exist_ok=True)
    os.makedirs("public/assets", exist_ok=True)

    blend_path = os.path.abspath("public/models/baja_buggy.blend")
    glb_path = os.path.abspath("public/models/baja_buggy.glb")
    godot_glb_path = os.path.abspath("godot_project/assets/baja_buggy.glb")

    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    shutil.copyfile(glb_path, godot_glb_path)
    print(f"EXPORTED_BAJA_BUGGY_GLB_SUCCESS {glb_path}")

    _, cam = setup_studio_preview_scene()

    cam.data.type = "PERSP"
    cam.data.lens = 48
    look_at(cam, (-4.8, -5.1, 2.35), (0.0, 0.0, 0.72))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/baja_preview_front.png")
    bpy.ops.render.render(write_still=True)

    look_at(cam, (4.8, 5.1, 2.40), (0.0, 0.05, 0.72))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/baja_preview_rear.png")
    bpy.ops.render.render(write_still=True)

    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.85
    look_at(cam, (0.0, -6.5, 0.78), (0.0, 0.0, 0.78))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/baja_preview_ortho_front.png")
    bpy.ops.render.render(write_still=True)

    look_at(cam, (0.0, 6.5, 0.78), (0.0, 0.0, 0.78))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/baja_preview_ortho_rear.png")
    bpy.ops.render.render(write_still=True)

    cam.data.ortho_scale = 5.0
    look_at(cam, (6.5, 0.0, 0.78), (0.0, 0.0, 0.78))
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/baja_preview_side.png")
    bpy.ops.render.render(write_still=True)

    look_at(cam, (0.0, 0.0, 7.5), (0.0, 0.0, 0.0))
    cam.rotation_euler = Euler((0.0, 0.0, math.radians(-90)), "XYZ")
    bpy.context.scene.render.filepath = os.path.abspath("public/assets/baja_preview_top.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
