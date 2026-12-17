import bpy
import math
import os
from mathutils import Vector


def clean_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def apply_flat_shading(obj):
    if obj.type != 'MESH':
        return
    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = False
    if hasattr(mesh, 'use_auto_smooth'):
        mesh.use_auto_smooth = False


def create_mat(name, base_color=(0.5, 0.5, 0.5, 1.0), roughness=0.5, metallic=0.3, emissive=None, emissive_strength=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs['Base Color'].default_value = base_color
        bsdf.inputs['Roughness'].default_value = roughness
        bsdf.inputs['Metallic'].default_value = metallic
        if emissive is not None:
            if 'Emission Color' in bsdf.inputs:
                bsdf.inputs['Emission Color'].default_value = emissive
            elif 'Emission' in bsdf.inputs:
                bsdf.inputs['Emission'].default_value = emissive
            if 'Emission Strength' in bsdf.inputs:
                bsdf.inputs['Emission Strength'].default_value = emissive_strength
    return mat


def add_box(name, loc, size, mat, rot=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name
    obj.scale = (size[0] * 0.5, size[1] * 0.5, size[2] * 0.5)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    apply_flat_shading(obj)
    return obj


def add_cyl(name, loc, diameter, depth, mat, rot=(0.0, 0.0, 0.0), vertices=18):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=diameter * 0.5, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name
    obj.data.materials.append(mat)
    apply_flat_shading(obj)
    return obj


def add_strut(name, p1, p2, thickness, mat):
    v1 = Vector(p1)
    v2 = Vector(p2)
    diff = v2 - v1
    length = diff.length
    if length < 1e-4:
        return None
    mid = (v1 + v2) * 0.5
    quat = diff.normalized().to_track_quat('Z', 'Y')
    bpy.ops.mesh.primitive_cube_add(location=mid)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = quat
    obj.scale = (thickness * 0.5, thickness * 0.5, length * 0.5)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.append(mat)
    apply_flat_shading(obj)
    return obj


def join_by_material(objs, target_name):
    if not objs:
        return None
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = target_name
    joined.data.name = target_name
    apply_flat_shading(joined)
    return joined


def build_start_gantry():
    clean_scene()

    mat_steel = create_mat("Mat_Gantry_Steel", (0.62, 0.66, 0.72, 1.0), roughness=0.38, metallic=0.62)
    mat_steel_dark = create_mat("Mat_Gantry_DarkSteel", (0.13, 0.15, 0.19, 1.0), roughness=0.48, metallic=0.5)
    mat_concrete = create_mat("Mat_Gantry_Concrete", (0.5, 0.51, 0.52, 1.0), roughness=0.88, metallic=0.04)
    mat_flag = create_mat("Mat_Gantry_Flag", (0.86, 0.87, 0.84, 1.0), roughness=0.72, metallic=0.02)
    mat_led = create_mat(
        "Mat_Gantry_LEDStrip",
        (0.10, 0.42, 0.58, 1.0),
        roughness=0.35,
        metallic=0.0,
        emissive=(0.16, 0.72, 1.0, 1.0),
        emissive_strength=3.2,
    )
    mat_flood = create_mat(
        "Mat_Gantry_Flood",
        (0.85, 0.82, 0.72, 1.0),
        roughness=0.4,
        metallic=0.0,
        emissive=(1.0, 0.93, 0.78, 1.0),
        emissive_strength=3.4,
    )
    mat_sig_green = create_mat(
        "Mat_Gantry_SigGreen",
        (0.10, 0.18, 0.12, 1.0),
        roughness=0.32,
        metallic=0.0,
        emissive=(0.10, 0.9, 0.32, 1.0),
        emissive_strength=1.8,
    )
    mat_sig_red = create_mat(
        "Mat_Gantry_SigRed",
        (0.18, 0.08, 0.08, 1.0),
        roughness=0.32,
        metallic=0.0,
        emissive=(1.0, 0.16, 0.12, 1.0),
        emissive_strength=1.8,
    )

    # Track/road corridor spans x = +/- 7.2 m; pillars stand clear of the shoulders at x = +/- 9.2 m.
    pillar_xs = [-9.2, 9.2]
    half_depth = 0.46
    pillar_top_z = 8.2
    beam_bot_z = 6.7
    beam_top_z = 8.2
    chord_t = 0.12
    brace_t = 0.07

    steel_objs = []
    dark_objs = []
    concrete_objs = []
    flag_objs = []
    led_objs = []
    flood_objs = []
    sig_green_objs = []
    sig_red_objs = []

    # 1. Stepped concrete footings + space-frame lattice towers
    for side_idx, px in enumerate(pillar_xs):
        concrete_objs.append(add_box(f"FootingLower_{side_idx}", (px, 0.0, 0.18), (1.75, 1.75, 0.36), mat_concrete))
        concrete_objs.append(add_box(f"FootingUpper_{side_idx}", (px, 0.0, 0.50), (1.25, 1.25, 0.28), mat_concrete))
        dark_objs.append(add_box(f"BaseCollar_{side_idx}", (px, 0.0, 0.74), (1.06, 1.06, 0.20), mat_steel_dark))

        corners = [(-0.46, -half_depth), (0.46, -half_depth), (0.46, half_depth), (-0.46, half_depth)]
        for ci, (dx, dy) in enumerate(corners):
            steel_objs.append(add_strut(f"PillarChord_{side_idx}_{ci}", (px + dx, dy, 0.36), (px + dx, dy, pillar_top_z), chord_t, mat_steel))

        z_levels = [0.84, 1.82, 2.80, 3.78, 4.76, 5.73, beam_bot_z, beam_top_z]
        for li, z in enumerate(z_levels):
            for ci in range(4):
                c1 = corners[ci]
                c2 = corners[(ci + 1) % 4]
                steel_objs.append(add_strut(f"PillarRing_{side_idx}_{li}_{ci}", (px + c1[0], c1[1], z), (px + c2[0], c2[1], z), brace_t, mat_steel))
            if li < len(z_levels) - 1:
                z0 = z_levels[li]
                z1 = z_levels[li + 1]
                for ci in range(4):
                    c1 = corners[ci]
                    c2 = corners[(ci + 1) % 4]
                    steel_objs.append(add_strut(f"PillarDiagA_{side_idx}_{li}_{ci}", (px + c1[0], c1[1], z0), (px + c2[0], c2[1], z1), brace_t * 0.82, mat_steel))
                    steel_objs.append(add_strut(f"PillarDiagB_{side_idx}_{li}_{ci}", (px + c2[0], c2[1], z0), (px + c1[0], c1[1], z1), brace_t * 0.82, mat_steel))

    # 2. Overhead horizontal lattice box truss spanning the track
    span_x0 = -9.66
    span_x1 = 9.66
    beam_corners = [(-half_depth, beam_bot_z), (half_depth, beam_bot_z), (half_depth, beam_top_z), (-half_depth, beam_top_z)]
    for ci, (by, bz) in enumerate(beam_corners):
        steel_objs.append(add_strut(f"BeamChord_{ci}", (span_x0, by, bz), (span_x1, by, bz), chord_t, mat_steel))

    num_bays = 16
    xs = [span_x0 + (span_x1 - span_x0) * (i / num_bays) for i in range(num_bays + 1)]
    for bi in range(len(xs)):
        x = xs[bi]
        for ci in range(4):
            p1 = beam_corners[ci]
            p2 = beam_corners[(ci + 1) % 4]
            steel_objs.append(add_strut(f"BeamFrame_{bi}_{ci}", (x, p1[0], p1[1]), (x, p2[0], p2[1]), brace_t, mat_steel))
        if bi < len(xs) - 1:
            x0 = xs[bi]
            x1 = xs[bi + 1]
            for ci in range(4):
                p1 = beam_corners[ci]
                p2 = beam_corners[(ci + 1) % 4]
                steel_objs.append(add_strut(f"BeamDiagA_{bi}_{ci}", (x0, p1[0], p1[1]), (x1, p2[0], p2[1]), brace_t * 0.82, mat_steel))
                steel_objs.append(add_strut(f"BeamDiagB_{bi}_{ci}", (x1, p1[0], p1[1]), (x0, p2[0], p2[1]), brace_t * 0.82, mat_steel))

    # 3. Dark steel signboard backing frame (dynamic banner/chronometer panels are mounted on it in code)
    sign_w, sign_h, sign_d = 6.64, 2.24, 1.02
    sign_z = 7.45
    dark_objs.append(add_box("SponsorFrame", (0.0, 0.0, sign_z), (sign_w, sign_d, sign_h), mat_steel_dark))

    # 4. Top signal light pods (green, green, red) — large round lenses with hoods
    for idx, lx in enumerate([-1.5, 0.0, 1.5]):
        sig_mat = mat_sig_red if idx == 2 else mat_sig_green
        sig_list = sig_red_objs if idx == 2 else sig_green_objs
        dark_objs.append(add_box(f"SignalPod_{idx}", (lx, 0.0, 9.14), (1.06, 0.84, 0.82), mat_steel_dark))
        dark_objs.append(add_box(f"SignalStand_{idx}", (lx, 0.0, 8.68), (0.32, 0.32, 0.26), mat_steel_dark))
        dark_objs.append(add_box(f"SignalHood_{idx}", (lx, 0.0, 9.60), (1.16, 0.94, 0.08), mat_steel_dark))
        for side_sign, tag in ((-1.0, "F"), (1.0, "B")):
            sig_list.append(add_cyl(f"SignalLens{tag}_{idx}", (lx, side_sign * 0.43, 9.12), 0.68, 0.07, sig_mat, rot=(math.pi * 0.5, 0.0, 0.0)))

    # 5. LED accent strips along the truss (cyan/blue glow for night readability)
    led_objs.append(add_box("LedStripBeamFrontBot", (0.0, 0.55, 6.60), (18.6, 0.06, 0.10), mat_led))
    led_objs.append(add_box("LedStripBeamBackBot", (0.0, -0.55, 6.60), (18.6, 0.06, 0.10), mat_led))
    led_objs.append(add_box("LedStripBeamFrontTop", (0.0, 0.55, 8.30), (18.6, 0.06, 0.08), mat_led))
    led_objs.append(add_box("LedStripBeamBackTop", (0.0, -0.55, 8.30), (18.6, 0.06, 0.08), mat_led))
    for s_idx, px in enumerate(pillar_xs):
        inner_x = px - 0.555 if px > 0 else px + 0.555
        for yside in (-0.555, 0.555):
            led_objs.append(add_box(f"LedStripPillar_{s_idx}_{yside}", (inner_x, yside, 3.55), (0.06, 0.06, 5.45), mat_led))

    # 6. Floodlight fixtures on top of the truss (emissive lenses + dark housings)
    for f_idx, fx in enumerate([-7.1, -4.2, 4.2, 7.1]):
        dark_objs.append(add_box(f"FloodHousing_{f_idx}", (fx, 0.0, 8.44), (0.66, 0.52, 0.30), mat_steel_dark))
        for yside in (-0.27, 0.27):
            flood_objs.append(add_box(f"FloodLensY_{f_idx}_{yside}", (fx, yside, 8.38), (0.50, 0.05, 0.20), mat_flood))
        flood_objs.append(add_box(f"FloodLensDown_{f_idx}", (fx, 0.0, 8.27), (0.50, 0.36, 0.05), mat_flood))

    # 7. Corner vertical flagpoles + flags
    for f_idx, fx in enumerate([-7.8, 7.8]):
        steel_objs.append(add_strut(f"Flagpole_{f_idx}", (fx, 0.0, beam_top_z), (fx, 0.0, 11.45), 0.09, mat_steel))
        dark_objs.append(add_box(f"FlagFinial_{f_idx}", (fx, 0.0, 11.50), (0.15, 0.15, 0.13), mat_steel_dark))
        flag_objs.append(add_box(f"FlagCloth_{f_idx}", (fx + 0.72, 0.0, 10.42), (1.38, 0.06, 1.9), mat_flag))

    join_by_material(steel_objs, "Gantry_Steel")
    join_by_material(dark_objs, "Gantry_DarkSteel")
    join_by_material(concrete_objs, "Gantry_Concrete")
    join_by_material(flag_objs, "Gantry_Flags")
    join_by_material(led_objs, "Gantry_LEDStrips")
    join_by_material(flood_objs, "Gantry_FloodLights")
    join_by_material(sig_green_objs, "Gantry_SigGreen")
    join_by_material(sig_red_objs, "Gantry_SigRed")

    out_dir = os.path.abspath("public/assets/models")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, "start_gantry.glb")

    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_yup=True,
    )
    print(f"SUCCESS: Exported Start Gantry GLB to {out_path} (size: {os.path.getsize(out_path)} bytes)")


if __name__ == "__main__":
    build_start_gantry()
