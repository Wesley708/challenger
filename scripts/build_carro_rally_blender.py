import bpy, bmesh, math
from mathutils import Vector, Matrix

# ============================================================================
# CARRO_RALLY v2 — Low-poly 1980s rally sedan rebuilt to match the reference
# Rebuilds only the Carro_Rally_Modelo collection inside the current .blend,
# preserving the Studio_Carro and chess collections.
# ============================================================================

SCENE_NAME = 'Carro_Rally'
BLEND_PATH = '/home/wesley/Documentos/carro_rally.blend'
GLB_PATH = '/home/wesley/Documentos/carro_rally.glb'
PREVIEW_FRONT = '/home/wesley/Documentos/carro_rally_preview_frente.png'
PREVIEW_REAR = '/home/wesley/Documentos/carro_rally_preview_traseira.png'
PREVIEW_SIDE = '/tmp/opencode/rally_preview_side.png'
PREVIEW_FRONT_ORTHO = '/tmp/opencode/rally_preview_front.png'
PREVIEW_TOP = '/tmp/opencode/rally_preview_top.png'

# ---------------------------------------------------------------- scene/collection
scene = bpy.data.scenes.get(SCENE_NAME) or bpy.context.scene
if bpy.context.window and bpy.context.window.scene != scene:
    bpy.context.window.scene = scene

car_coll = bpy.data.collections.get('Carro_Rally_Modelo')
if car_coll is None:
    car_coll = bpy.data.collections.new('Carro_Rally_Modelo')
    scene.collection.children.link(car_coll)

for ob in list(car_coll.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for mat in list(bpy.data.materials):
    if mat.name.startswith('M_Carro_') or mat.name.startswith('M_Placa'):
        bpy.data.materials.remove(mat)
for me in list(bpy.data.meshes):
    if me.users == 0:
        bpy.data.meshes.remove(me)

scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x = 1280
scene.render.resolution_y = 800
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.film_transparent = False

# ---------------------------------------------------------------- materials
def make_mat(name, color, metallic=0.0, roughness=0.5, coat=0.0, coat_rough=0.08,
             emission=None, emission_strength=0.0, alpha=1.0):
    m = bpy.data.materials.new('M_Carro_' + name)
    m.use_nodes = True
    m.use_backface_culling = False
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    def set_in(k, v):
        if k in bsdf.inputs:
            bsdf.inputs[k].default_value = v
    set_in('Base Color', (*color, 1.0))
    set_in('Metallic', metallic)
    set_in('Roughness', roughness)
    set_in('Coat Weight', coat)
    set_in('Coat Roughness', coat_rough)
    set_in('Alpha', alpha)
    if alpha < 0.999:
        m.surface_render_method = 'DITHERED'
    if emission is not None:
        set_in('Emission Color', (*emission, 1.0))
        set_in('Emission Strength', emission_strength)
    m.diffuse_color = (*color, 1.0)
    return m

mat_body      = make_mat('Pintura_Prata', (0.80, 0.82, 0.85), metallic=0.36, roughness=0.27, coat=0.72, coat_rough=0.055)
mat_trim      = make_mat('Preto_Fosco', (0.018, 0.020, 0.023), metallic=0.08, roughness=0.58)
mat_plastic   = make_mat('Plastico_Escuro', (0.03, 0.032, 0.036), metallic=0.0, roughness=0.64)
mat_glass     = make_mat('Vidro_Fumê', (0.018, 0.023, 0.031), metallic=0.05, roughness=0.24, coat=0.38, coat_rough=0.12)
mat_headlight = make_mat('Farol', (0.64, 0.68, 0.72), metallic=0.38, roughness=0.10, coat=0.85, coat_rough=0.03)
mat_amber     = make_mat('Laranja', (0.91, 0.29, 0.025), metallic=0.08, roughness=0.25, coat=0.5, coat_rough=0.06,
                         emission=(0.9, 0.19, 0.015), emission_strength=0.30)
mat_red       = make_mat('Vermelho', (0.55, 0.016, 0.012), metallic=0.12, roughness=0.23, coat=0.55, coat_rough=0.05,
                         emission=(0.55, 0.012, 0.008), emission_strength=0.30)
mat_tire      = make_mat('Pneu', (0.015, 0.016, 0.018), metallic=0.0, roughness=0.88)
mat_rim       = make_mat('Roda_Escura', (0.070, 0.076, 0.088), metallic=0.82, roughness=0.32, coat=0.22)
mat_rim_lip   = make_mat('Aro_Brilhante', (0.60, 0.62, 0.66), metallic=1.0, roughness=0.18)
mat_spoke     = make_mat('Roda_Raios', (0.36, 0.38, 0.42), metallic=0.88, roughness=0.26, coat=0.25, coat_rough=0.06)
mat_metal     = make_mat('Metal_Escapamento', (0.30, 0.31, 0.33), metallic=0.92, roughness=0.30)
mat_darkglass = make_mat('Grade_Escura', (0.045, 0.050, 0.058), metallic=0.55, roughness=0.34)
mat_slats     = make_mat('Aletas_Grade', (0.115, 0.122, 0.134), metallic=0.68, roughness=0.34)
mat_intercool = make_mat('Intercooler', (0.19, 0.20, 0.22), metallic=0.78, roughness=0.40)
mat_plate     = make_mat('Placa_Branca', (0.68, 0.69, 0.66), metallic=0.0, roughness=0.46)

# ---------------------------------------------------------------- helpers
def link_obj(ob):
    car_coll.objects.link(ob)
    return ob

def deselect_all():
    for o in bpy.context.selected_objects:
        o.select_set(False)

def mesh_from_data(name, verts, faces, mats, mat_index=None, smooth_angle=None, recalc=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    if recalc:
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
    ob = bpy.data.objects.new(name, me)
    link_obj(ob)
    if not isinstance(mats, (list, tuple)):
        mats = [mats]
    for m in mats:
        me.materials.append(m)
    if mat_index is not None:
        for p, mi in zip(me.polygons, mat_index):
            p.material_index = mi
    if smooth_angle is not None:
        smooth_obj(ob, smooth_angle)
    return ob

def add_bevel(ob, width, segments=2, angle=30):
    deselect_all()
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    mod = ob.modifiers.new('Bevel', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(angle)
    try:
        bpy.ops.object.modifier_apply(modifier=mod.name)
    except Exception as e:
        print('bevel fail', ob.name, e)
    ob.select_set(False)

def smooth_obj(ob, angle=35):
    deselect_all()
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    try:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
    except Exception:
        for p in ob.data.polygons:
            p.use_smooth = True
    ob.select_set(False)

def add_box(name, dims, loc, mat, bevel=0.0, rot=(0, 0, 0), segments=2, angle=30):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= dims[0]
        v.co.y *= dims[1]
        v.co.z *= dims[2]
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    link_obj(ob)
    ob.location = loc
    ob.rotation_euler = rot
    me.materials.append(mat)
    if bevel > 0:
        add_bevel(ob, bevel, segments, angle)
    return ob

def add_cylinder(name, radius, depth, loc, mat, axis='Z', segments=28, bevel=0.0, rot_extra=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments,
                          radius1=radius, radius2=radius, depth=depth)
    if axis == 'X':
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'), verts=bm.verts)
    elif axis == 'Y':
        bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    link_obj(ob)
    ob.location = loc
    if rot_extra is not None:
        ob.rotation_euler = rot_extra
    me.materials.append(mat)
    if bevel > 0:
        add_bevel(ob, bevel, 2)
    return ob

def add_ring_x(name, r_in, r_out, depth, x_center, mat, segments=28):
    verts = []
    faces = []
    hd = depth * 0.5
    for i in range(segments):
        a = 2 * math.pi * i / segments
        cy = math.cos(a)
        sz = math.sin(a)
        verts.extend([
            (x_center + hd, r_out * cy, r_out * sz),  # 0 outer front
            (x_center - hd, r_out * cy, r_out * sz),  # 1 outer back
            (x_center - hd, r_in * cy, r_in * sz),    # 2 inner back
            (x_center + hd, r_in * cy, r_in * sz),    # 3 inner front
        ])
    for i in range(segments):
        j = (i + 1) % segments
        a = i * 4
        b = j * 4
        faces.append((a + 0, b + 0, b + 1, a + 1))  # outer wall
        faces.append((a + 3, a + 2, b + 2, b + 3))  # inner wall
        faces.append((a + 0, a + 3, b + 3, b + 0))  # front face
        faces.append((a + 1, b + 1, b + 2, a + 2))  # back face
    return mesh_from_data(name, verts, faces, mat, smooth_angle=36)

def add_tire_x(name, r_in, r_out, width, mat, segments=40):
    # revolved tire cross-section around the X axis (open center so the rim/spokes are visible)
    hw = width * 0.5
    profile = [
        (-hw + 0.012, r_in),
        (-hw + 0.002, r_in + 0.018),
        (-hw + 0.004, r_out * 0.80),
        (-hw + 0.030, r_out * 0.955),
        (-hw + 0.060, r_out),
        ( hw - 0.060, r_out),
        ( hw - 0.030, r_out * 0.955),
        ( hw - 0.004, r_out * 0.80),
        ( hw - 0.002, r_in + 0.018),
        ( hw - 0.012, r_in),
    ]
    np = len(profile)
    verts = []
    faces = []
    for i in range(segments):
        a = 2 * math.pi * i / segments
        cy = math.cos(a)
        sz = math.sin(a)
        for (xx, rr) in profile:
            verts.append((xx, rr * cy, rr * sz))
    for i in range(segments):
        j = (i + 1) % segments
        a = i * np
        b = j * np
        for k in range(np):
            k2 = (k + 1) % np
            faces.append((a + k, b + k, b + k2, a + k2))
    return mesh_from_data(name, verts, faces, mat, smooth_angle=42)

def add_plate(name, pts, mat):
    return mesh_from_data(name, pts, [tuple(range(len(pts)))], mat, recalc=False)

def apply_boolean(target, cutter):
    deselect_all()
    bpy.context.view_layer.objects.active = target
    target.select_set(True)
    mod = target.modifiers.new('ArchCut', 'BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.solver = 'EXACT'
    mod.object = cutter
    try:
        bpy.ops.object.modifier_apply(modifier=mod.name)
    except Exception as e:
        print('boolean fail', e)
    target.select_set(False)
    bpy.data.objects.remove(cutter, do_unlink=True)

def join_objects(objs, name):
    deselect_all()
    objs = [o for o in objs if o is not None]
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.active_object
    ob.name = name
    ob.select_set(False)
    return ob

# ---------------------------------------------------------------- body profile
# (y, half_width, bottom_z, top_z) — front is +Y, rear is -Y, +X is car right
body_stations = [
    ( 2.06, 0.815, 0.305, 0.730),
    ( 1.98, 0.850, 0.255, 0.770),
    ( 1.82, 0.875, 0.235, 0.808),
    ( 1.48, 0.885, 0.225, 0.848),
    ( 1.10, 0.885, 0.220, 0.872),
    ( 0.66, 0.880, 0.220, 0.895),
    ( 0.20, 0.880, 0.220, 0.900),
    (-0.55, 0.880, 0.220, 0.900),
    (-1.05, 0.885, 0.220, 0.895),
    (-1.46, 0.885, 0.230, 0.888),
    (-1.86, 0.875, 0.250, 0.878),
    (-2.04, 0.845, 0.275, 0.868),
    (-2.12, 0.805, 0.315, 0.835),
]

def body_top_z(y):
    ys = [s[0] for s in body_stations]
    if y >= ys[0]:
        return body_stations[0][3]
    if y <= ys[-1]:
        return body_stations[-1][3]
    for i in range(len(ys) - 1):
        y0, y1 = ys[i], ys[i + 1]
        if y0 >= y >= y1:
            t = (y0 - y) / (y0 - y1)
            return body_stations[i][3] * (1 - t) + body_stations[i + 1][3] * t
    return body_stations[-1][3]

def body_params(y):
    ys = [s[0] for s in body_stations]
    if y >= ys[0]:
        return body_stations[0][1:]
    if y <= ys[-1]:
        return body_stations[-1][1:]
    for i in range(len(ys) - 1):
        y0, y1 = ys[i], ys[i + 1]
        if y0 >= y >= y1:
            t = (y0 - y) / (y0 - y1)
            return tuple(body_stations[i][j] * (1 - t) + body_stations[i + 1][j] * t for j in (1, 2, 3))
    return body_stations[-1][1:]

def body_side_x(y, z):
    w, zb, zt = body_params(y)
    prof = [
        (zb, w * 0.78),
        (zb + 0.06, w * 0.94),
        (zb + 0.22, w),
        (zt - 0.24, w),
        (zt - 0.10, w * 0.975),
        (zt, w * 0.86),
    ]
    if z <= prof[0][0]:
        return prof[0][1]
    if z >= prof[-1][0]:
        return prof[-1][1]
    for i in range(len(prof) - 1):
        z0, x0 = prof[i]
        z1, x1 = prof[i + 1]
        if z1 >= z >= z0:
            if z1 - z0 < 1e-6:
                return min(x0, x1)
            t = (z - z0) / (z1 - z0)
            return x0 + (x1 - x0) * t
    return prof[-1][1]

def body_ring(y, w, zb, zt):
    pts = [
        ( w * 0.78, zb),
        ( w * 0.94, zb + 0.06),
        ( w,        zb + 0.22),
        ( w,        zt - 0.24),
        ( w * 0.975,zt - 0.10),
        ( w * 0.86, zt),
        (-w * 0.86, zt),
        (-w * 0.975,zt - 0.10),
        (-w,        zt - 0.24),
        (-w,        zb + 0.22),
        (-w * 0.94, zb + 0.06),
        (-w * 0.78, zb),
    ]
    return [(x, y, z) for x, z in pts]

static_parts = []

# ---------------------------------------------------------------- lower body shell
verts = []
rings = []
for (y, w, zb, zt) in body_stations:
    ring = body_ring(y, w, zb, zt)
    idxs = []
    for p in ring:
        idxs.append(len(verts))
        verts.append(p)
    rings.append(idxs)
faces = []
for k in range(len(rings) - 1):
    a = rings[k]
    b = rings[k + 1]
    n = len(a)
    for i in range(n):
        j = (i + 1) % n
        faces.append((a[i], a[j], b[j], b[i]))
faces.append(tuple(reversed(rings[0])))
faces.append(tuple(rings[-1]))
body = mesh_from_data('Carro_Body', verts, faces, mat_body, smooth_angle=35)

# cut wheel arches
for axle_y in (1.34, -1.32):
    cutter = add_cylinder('cutter', 0.372, 2.7, (0, axle_y, 0.34), mat_body, axis='X', segments=40)
    apply_boolean(body, cutter)

add_bevel(body, 0.012, 1, 28)
smooth_obj(body, 34)
static_parts.append(body)

# ---------------------------------------------------------------- cabin / roof
cabin_stations = [
    ( 0.76, 0.815, 0.715, 0.895),
    ( 0.66, 0.812, 0.705, 0.955),
    ( 0.50, 0.808, 0.700, 1.060),
    ( 0.34, 0.805, 0.690, 1.170),
    ( 0.19, 0.802, 0.680, 1.275),
    ( 0.02, 0.800, 0.675, 1.325),
    (-0.24, 0.802, 0.675, 1.345),
    (-0.48, 0.806, 0.670, 1.335),
    (-0.68, 0.810, 0.665, 1.295),
    (-0.86, 0.814, 0.670, 1.205),
    (-1.04, 0.818, 0.680, 1.095),
    (-1.20, 0.820, 0.700, 0.980),
    (-1.32, 0.820, 0.720, 0.905),
]
CABIN_ZB = 0.86

def cabin_ring(y, wb, wt, zt):
    h = max(zt - CABIN_ZB, 0.01)
    pts = [
        (-wb * 0.98, CABIN_ZB),
        ( wb * 0.98, CABIN_ZB),
        ( wb,        CABIN_ZB + h * 0.30),
        ( wt,        zt - h * 0.10),
        ( wt * 0.86, zt),
        (-wt * 0.86, zt),
        (-wt,        zt - h * 0.10),
        (-wb,        CABIN_ZB + h * 0.30),
    ]
    return [(x, y, z) for x, z in pts]

def cabin_params(y):
    ys = [s[0] for s in cabin_stations]
    if y >= ys[0]:
        return cabin_stations[0][1:]
    if y <= ys[-1]:
        return cabin_stations[-1][1:]
    for i in range(len(ys) - 1):
        y0, y1 = ys[i], ys[i + 1]
        if y0 >= y >= y1:
            t = (y0 - y) / (y0 - y1)
            return tuple(cabin_stations[i][j] * (1 - t) + cabin_stations[i + 1][j] * t for j in (1, 2, 3))
    return cabin_stations[-1][1:]

def cabin_side_x(y, z):
    wb, wt, zt = cabin_params(y)
    h = max(zt - CABIN_ZB, 0.01)
    prof = [
        (CABIN_ZB, wb * 0.98),
        (CABIN_ZB + h * 0.30, wb),
        (zt - h * 0.10, wt),
        (zt, wt * 0.86),
    ]
    if z <= prof[0][0]:
        return prof[0][1]
    if z >= prof[-1][0]:
        return prof[-1][1]
    for i in range(len(prof) - 1):
        z0, x0 = prof[i]
        z1, x1 = prof[i + 1]
        if z1 >= z >= z0:
            if z1 - z0 < 1e-6:
                return x1
            t = (z - z0) / (z1 - z0)
            return x0 + (x1 - x0) * t
    return prof[-1][1]

verts = []
rings = []
for (y, wb, wt, zt) in cabin_stations:
    ring = cabin_ring(y, wb, wt, zt)
    idxs = []
    for p in ring:
        idxs.append(len(verts))
        verts.append(p)
    rings.append(idxs)
faces = []
for k in range(len(rings) - 1):
    a = rings[k]
    b = rings[k + 1]
    n = len(a)
    for i in range(n):
        j = (i + 1) % n
        faces.append((a[i], a[j], b[j], b[i]))
faces.append(tuple(reversed(rings[0])))
faces.append(tuple(rings[-1]))
cabin = mesh_from_data('Carro_Cabin', verts, faces, mat_body, smooth_angle=35)
add_bevel(cabin, 0.010, 1, 28)
smooth_obj(cabin, 35)
static_parts.append(cabin)

# ---------------------------------------------------------------- glazing
def roof_top_z(y):
    ys = [s[0] for s in cabin_stations]
    if y >= ys[0]:
        return cabin_stations[0][3]
    if y <= ys[-1]:
        return cabin_stations[-1][3]
    for i in range(len(ys) - 1):
        y0, y1 = ys[i], ys[i + 1]
        if y0 >= y >= y1:
            t = (y0 - y) / (y0 - y1)
            return cabin_stations[i][3] * (1 - t) + cabin_stations[i + 1][3] * t
    return cabin_stations[-1][3]

def build_roof_glazing(name, y_back, w_back, y_front, w_front, normal, mat_trim, mat_glass):
    n = Vector(normal).normalized()
    rows = 6
    cols = 4
    def build(off, shrink, mat):
        verts = []
        faces = []
        y0 = y_back + (y_front - y_back) * shrink
        y1 = y_back + (y_front - y_back) * (1 - shrink)
        for ri in range(rows + 1):
            t = ri / rows
            yy = y0 + (y1 - y0) * t
            ww = (w_back * (1 - t) + w_front * t) * (1 - shrink * 1.6)
            zz = roof_top_z(yy) + 0.002
            for ci in range(cols + 1):
                xx = -ww + 2 * ww * ci / cols
                verts.append((xx + n.x * off, yy + n.y * off, zz + n.z * off))
        nc = cols + 1
        for ri in range(rows):
            for ci in range(cols):
                a = ri * nc + ci
                b = a + 1
                c = (ri + 1) * nc + ci + 1
                d = (ri + 1) * nc + ci
                faces.append((a, b, c, d))
        return mesh_from_data(name + ('_Trim' if mat is mat_trim else '_Glass'), verts, faces, mat, recalc=False)
    static_parts.append(build(0.007, 0.0, mat_trim))
    static_parts.append(build(0.013, 0.055, mat_glass))

# Windshield
build_roof_glazing('Windshield', 0.700, 0.600, 0.205, 0.530, (0, 0.329, 0.495), mat_trim, mat_glass)
# Rear window
build_roof_glazing('RearGlass', -1.140, 0.560, -0.725, 0.515, (0, -0.27, 0.415), mat_trim, mat_glass)

def _window_rows_patch(name, pts2d, sign, scale, off, rows=5, cols=3):
    cy = sum(p[0] for p in pts2d) / len(pts2d)
    cz = sum(p[1] for p in pts2d) / len(pts2d)
    poly = [(cy + (y - cy) * scale, cz + (z - cz) * scale) for y, z in pts2d]
    zmin = min(p[1] for p in poly)
    zmax = max(p[1] for p in poly)
    grid = []
    for ri in range(rows + 1):
        zz = zmin + (zmax - zmin) * (ri / rows)
        # keep top row slightly below apex so the trapezoid/triangle still has width
        if ri == rows:
            zz = zmax - 0.002
        ys = []
        n = len(poly)
        for i in range(n):
            y1, z1 = poly[i]
            y2, z2 = poly[(i + 1) % n]
            if abs(z2 - z1) < 1e-9:
                continue
            if (z1 <= zz <= z2) or (z2 <= zz <= z1):
                t = (zz - z1) / (z2 - z1)
                ys.append(y1 + (y2 - y1) * t)
        if len(ys) < 2:
            continue
        ymin, ymax = min(ys), max(ys)
        _, _, zt = cabin_params(0.5 * (ymin + ymax))
        zz = min(zz, zt - 0.022)
        row = []
        for ci in range(cols + 1):
            yy = ymin + (ymax - ymin) * (ci / cols)
            xx = sign * (cabin_side_x(yy, zz) + off)
            row.append((xx, yy, zz))
        grid.append(row)
    verts = []
    faces = []
    for row in grid:
        verts.extend(row)
    nc = cols + 1
    for ri in range(len(grid) - 1):
        for ci in range(cols):
            a = ri * nc + ci
            b = a + 1
            c = (ri + 1) * nc + ci + 1
            d = (ri + 1) * nc + ci
            faces.append((a, b, c, d))
    return mesh_from_data(name, verts, faces, mat_trim, recalc=False)

def add_side_window(name, pts2d, sign, trim_scale, glass_scale):
    # trim patch slightly outside the cabin, then glass patch on top of it
    trim_mesh = _window_rows_patch(name + '_Trim', pts2d, sign, trim_scale, 0.018, rows=5, cols=3)
    # reuse computed geometry function with different material
    # (build glass separately so it uses mat_glass)
    cy = sum(p[0] for p in pts2d) / len(pts2d)
    cz = sum(p[1] for p in pts2d) / len(pts2d)
    poly = [(cy + (y - cy) * glass_scale, cz + (z - cz) * glass_scale) for y, z in pts2d]
    zmin = min(p[1] for p in poly)
    zmax = max(p[1] for p in poly)
    rows, cols = 5, 3
    grid = []
    for ri in range(rows + 1):
        zz = zmin + (zmax - zmin) * (ri / rows)
        if ri == rows:
            zz = zmax - 0.002
        ys = []
        n = len(poly)
        for i in range(n):
            y1, z1 = poly[i]
            y2, z2 = poly[(i + 1) % n]
            if abs(z2 - z1) < 1e-9:
                continue
            if (z1 <= zz <= z2) or (z2 <= zz <= z1):
                t = (zz - z1) / (z2 - z1)
                ys.append(y1 + (y2 - y1) * t)
        if len(ys) < 2:
            continue
        ymin, ymax = min(ys), max(ys)
        _, _, zt = cabin_params(0.5 * (ymin + ymax))
        zz = min(zz, zt - 0.022)
        row = []
        for ci in range(cols + 1):
            yy = ymin + (ymax - ymin) * (ci / cols)
            xx = sign * (cabin_side_x(yy, zz) + 0.027)
            row.append((xx, yy, zz))
        grid.append(row)
    verts = []
    faces = []
    for row in grid:
        verts.extend(row)
    nc = cols + 1
    for ri in range(len(grid) - 1):
        for ci in range(cols):
            a = ri * nc + ci
            b = a + 1
            c = (ri + 1) * nc + ci + 1
            d = (ri + 1) * nc + ci
            faces.append((a, b, c, d))
    glass_mesh = mesh_from_data(name + '_Glass', verts, faces, mat_glass, recalc=False)
    static_parts.append(trim_mesh)
    static_parts.append(glass_mesh)

front_win = [(0.600, 0.925), (-0.205, 0.925), (-0.205, 1.235), (0.185, 1.232)]
rear_win  = [(-0.265, 0.925), (-0.830, 0.925), (-0.675, 1.232), (-0.265, 1.238)]
quarter_win = [(-0.900, 0.940), (-1.020, 0.940), (-0.765, 1.160)]
for sign in (1, -1):
    add_side_window('WinFront', front_win, sign, 1.12, 0.92)
    add_side_window('WinRear', rear_win, sign, 1.12, 0.91)
    add_side_window('WinQuarter', quarter_win, sign, 1.16, 0.88)

# thin black B/C pillar ribbons following the cabin surface
def add_pillar_ribbon(y_center, y_width, z0, z1, sign, off=0.024):
    verts_r = []
    faces_r = []
    nrows = 8
    for i in range(nrows + 1):
        zz = z0 + (z1 - z0) * (i / nrows)
        zt_top = cabin_params(y_center)[2]
        zz = min(zz, zt_top - 0.025)
        for yy in (y_center - y_width * 0.5, y_center + y_width * 0.5):
            xx = sign * (cabin_side_x(yy, zz) + off)
            verts_r.append((xx, yy, zz))
    for i in range(nrows):
        faces_r.append((i * 2, i * 2 + 1, (i + 1) * 2 + 1, (i + 1) * 2))
    static_parts.append(mesh_from_data('PillarTrim', verts_r, faces_r, mat_trim, recalc=False))

for sign in (1, -1):
    add_pillar_ribbon(-0.235, 0.060, 0.925, 1.235, sign)
    add_pillar_ribbon(-0.875, 0.055, 0.930, 1.185, sign)

# simple dark interior block so tinted glass has depth
static_parts.append(add_box('InteriorCore', (1.46, 2.15, 0.46), (0.0, -0.12, 0.70), mat_trim, bevel=0.04))

# ---------------------------------------------------------------- fender flares & wells
def make_flare(axle_y, side_sign):
    # (abs_x, radius) cross-section of the low-poly flared wheel arch lip
    section = [
        (0.858, 0.375),
        (0.948, 0.385),
        (0.964, 0.408),
        (0.952, 0.442),
        (0.858, 0.432),
        (0.858, 0.400),
    ]
    segs = 8
    a0 = -0.11
    a1 = math.pi + 0.11
    vs = []
    for i in range(segs + 1):
        t = a0 + (a1 - a0) * i / segs
        for (xx, rr) in section:
            y = axle_y + math.cos(t) * rr
            z = 0.34 + math.sin(t) * rr
            vs.append((side_sign * xx, y, z))
    ns = len(section)
    fs = []
    for i in range(segs):
        for j in range(ns):
            j2 = (j + 1) % ns
            a = i * ns + j
            b = i * ns + j2
            c = (i + 1) * ns + j2
            d = (i + 1) * ns + j
            fs.append((a, b, c, d))
    base1 = segs * ns
    fs.append(tuple(range(ns - 1, -1, -1)))
    fs.append(tuple(range(base1, base1 + ns)))
    ob = mesh_from_data('Flare', vs, fs, mat_body, smooth_angle=32)
    add_bevel(ob, 0.006, 1, 30)
    smooth_obj(ob, 32)
    return ob

for axle_y in (1.34, -1.32):
    for s in (1, -1):
        static_parts.append(make_flare(axle_y, s))
        disc = add_cylinder('WheelWell', 0.371, 0.035, (s * 0.69, axle_y, 0.34),
                            mat_trim, axis='X', segments=28)
        static_parts.append(disc)

# ---------------------------------------------------------------- floor & rockers
static_parts.append(add_box('Assoalho', (1.45, 3.45, 0.12), (0.0, 0.0, 0.185), mat_trim, bevel=0.02))
for sx in (1, -1):
    static_parts.append(add_box('Saia_Lateral', (0.045, 1.98, 0.065),
                                (sx * 0.873, -0.02, 0.222), mat_trim, bevel=0.015))

# ---------------------------------------------------------------- front fascia & bumper
# front bumper bar (body color), slimmer and integrated
static_parts.append(add_box('ParaChoque_F', (1.80, 0.15, 0.185), (0.0, 2.135, 0.455),
                            mat_body, bevel=0.018, segments=2))
static_parts.append(add_box('Valance_F', (1.74, 0.14, 0.115), (0.0, 2.12, 0.305),
                            mat_trim, bevel=0.012, segments=2))
static_parts.append(add_box('Splitter_F', (1.79, 0.25, 0.035), (0.0, 2.14, 0.222),
                            mat_trim, bevel=0.010))
# central lower intake & slats
static_parts.append(add_box('Grade_Inferior', (0.68, 0.03, 0.105), (0.0, 2.215, 0.445),
                            mat_darkglass, bevel=0.010))
for k in range(3):
    static_parts.append(add_box('Grade_Inferior_Slat', (0.62, 0.018, 0.012),
                                (0.0, 2.233, 0.412 + k * 0.033), mat_slats, bevel=0.003))
# side brake ducts
for sx in (1, -1):
    static_parts.append(add_box('Duto_Freio_Moldura', (0.19, 0.022, 0.12), (sx * 0.60, 2.206, 0.445),
                                mat_trim, bevel=0.008))
    static_parts.append(add_box('Duto_Freio', (0.165, 0.026, 0.095), (sx * 0.60, 2.214, 0.445),
                                mat_darkglass, bevel=0.009))
# amber corner indicators (wrap-around)
for sx in (1, -1):
    static_parts.append(add_box('Seta_Canto_F', (0.065, 0.155, 0.075),
                                (sx * 0.855, 2.105, 0.525), mat_amber, bevel=0.012))
    static_parts.append(add_box('Seta_F', (0.11, 0.018, 0.046),
                                (sx * 0.765, 2.215, 0.525), mat_amber, bevel=0.008))

# headlights (black housing + twin lenses each side)
for sx in (1, -1):
    static_parts.append(add_box('Farol_Caixa', (0.44, 0.050, 0.155),
                                (sx * 0.510, 2.062, 0.625), mat_trim, bevel=0.011))
    for inner in (0.415, 0.615):
        static_parts.append(add_box('Farol_Lente', (0.180, 0.026, 0.112),
                                    (sx * inner, 2.090, 0.625), mat_headlight, bevel=0.010))
    static_parts.append(add_box('Farol_Divisor', (0.016, 0.028, 0.118),
                                (sx * 0.515, 2.090, 0.625), mat_trim, bevel=0.003))
# slim center grille + badge
static_parts.append(add_box('Grade_F', (0.565, 0.030, 0.100), (0.0, 2.066, 0.625),
                            mat_darkglass, bevel=0.009))
for zz in (0.594, 0.625, 0.656):
    static_parts.append(add_box('Grade_F_Slat', (0.51, 0.018, 0.010), (0.0, 2.084, zz),
                                mat_slats, bevel=0.003))
static_parts.append(add_box('Emblema', (0.060, 0.020, 0.056), (0.0, 2.094, 0.625),
                            mat_rim_lip, bevel=0.010))

# ---------------------------------------------------------------- hood details
def hood_rot(y=1.45):
    # slope of hood in degrees around X (front lower)
    z0 = body_top_z(y + 0.25)
    z1 = body_top_z(y - 0.25)
    return math.atan2(z0 - z1, 0.5)

# raised hood scoop (offset to car right)
scoop_y = 1.47
scoop_z = body_top_z(scoop_y) + 0.022
scoop_rot = (hood_rot(scoop_y), 0, 0)
static_parts.append(add_box('Hood_Scoop', (0.28, 0.40, 0.055), (0.24, scoop_y, scoop_z),
                            mat_body, bevel=0.014, rot=scoop_rot, segments=2))
static_parts.append(add_box('Hood_Scoop_Boca', (0.215, 0.026, 0.036),
                            (0.24, scoop_y + 0.205, scoop_z + 0.005),
                            mat_trim, bevel=0.006, rot=scoop_rot))
static_parts.append(add_box('Hood_Scoop_Fundo', (0.17, 0.010, 0.020),
                            (0.24, scoop_y + 0.216, scoop_z + 0.004),
                            mat_darkglass, bevel=0.003, rot=scoop_rot))

# recessed louvered hood vent (left side)
vent_y = 1.48
vent_z = body_top_z(vent_y) + 0.006
vent_rot = (hood_rot(vent_y), 0, 0)
static_parts.append(add_box('Hood_Vent_Base', (0.185, 0.38, 0.016), (-0.35, vent_y, vent_z),
                            mat_darkglass, bevel=0.008, rot=vent_rot))
for k in range(4):
    yy = vent_y - 0.125 + k * 0.083
    static_parts.append(add_box('Hood_Vent_Slat', (0.155, 0.030, 0.014),
                                (-0.35, yy, vent_z + 0.011),
                                mat_slats, bevel=0.004, rot=vent_rot))
for sy in (1, -1):
    static_parts.append(add_box('Hood_Vent_Moldura', (0.016, 0.40, 0.020),
                                (-0.35 + sy * 0.095, vent_y, vent_z + 0.007),
                                mat_trim, bevel=0.003, rot=vent_rot))

# hood shut lines
for sx in (1, -1):
    static_parts.append(add_box('Hood_Friso_L', (0.010, 1.26, 0.006),
                                (sx * 0.70, 1.36, body_top_z(1.36) + 0.004), mat_trim))
static_parts.append(add_box('Hood_Friso_F', (1.39, 0.010, 0.006),
                            (0.0, 2.005, body_top_z(2.005) + 0.004), mat_trim))
# cowl vent strip
static_parts.append(add_box('Cowl_Vent', (1.20, 0.035, 0.012), (0.0, 0.795, body_top_z(0.795) + 0.004),
                            mat_trim, bevel=0.004))

# ---------------------------------------------------------------- rear fascia
# rear bumper & lower diffuser
static_parts.append(add_box('ParaChoque_T', (1.81, 0.15, 0.185), (0.0, -2.18, 0.455),
                            mat_body, bevel=0.018, segments=2))
static_parts.append(add_box('Valance_T', (1.72, 0.12, 0.090), (0.0, -2.17, 0.292),
                            mat_trim, bevel=0.012))
for sx in (1, -1):
    static_parts.append(add_box('Difusor_Aleta', (0.03, 0.14, 0.080),
                                (sx * 0.45, -2.195, 0.288), mat_trim, bevel=0.006))

# taillights: black surround + red inner lens + amber outer segment
for sx in (1, -1):
    static_parts.append(add_box('Lanterna_Caixa', (0.46, 0.040, 0.165),
                                (sx * 0.505, -2.125, 0.665), mat_trim, bevel=0.011))
    static_parts.append(add_box('Lanterna_Vermelha', (0.305, 0.022, 0.125),
                                (sx * 0.452, -2.151, 0.665), mat_red, bevel=0.010))
    static_parts.append(add_box('Lanterna_Laranja', (0.095, 0.022, 0.125),
                                (sx * 0.662, -2.151, 0.665), mat_amber, bevel=0.008))
# rear panel trim strip between lights
static_parts.append(add_box('Trunk_Trim', (0.56, 0.020, 0.030), (0.0, -2.130, 0.665),
                            mat_trim, bevel=0.005))
# rear plate on bumper (compact)
static_parts.append(add_box('Placa_T_Recesso', (0.40, 0.022, 0.12), (0.0, -2.258, 0.45),
                            mat_trim, bevel=0.008))
static_parts.append(add_box('Placa_T', (0.34, 0.012, 0.085), (0.0, -2.272, 0.45),
                            mat_plate, bevel=0.005))

# single exhaust (left / -X)
static_parts.append(add_cylinder('Escapamento', 0.045, 0.20, (-0.53, -2.18, 0.252),
                                 mat_metal, axis='Y', segments=20, bevel=0.006))
static_parts.append(add_cylinder('Escapamento_Ponta', 0.056, 0.045, (-0.53, -2.285, 0.252),
                                 mat_rim_lip, axis='Y', segments=20, bevel=0.006))
static_parts.append(add_cylinder('Escapamento_Furo', 0.041, 0.010, (-0.53, -2.309, 0.252),
                                 mat_trim, axis='Y', segments=20))

# trunk lid shut lines
for sx in (1, -1):
    static_parts.append(add_box('Trunk_Friso_L', (0.010, 0.88, 0.006),
                                (sx * 0.715, -1.63, body_top_z(-1.63) + 0.004), mat_trim))
static_parts.append(add_box('Trunk_Friso_R', (1.44, 0.010, 0.006),
                            (0.0, -2.075, body_top_z(-2.075) + 0.004), mat_trim))
# subtle ducktail lip
static_parts.append(add_box('Trunk_Lip', (1.46, 0.085, 0.032), (0.0, -2.055, body_top_z(-2.055) + 0.012),
                            mat_body, bevel=0.012))

# rear wing
wing_y = -1.925
wing_z = 1.045
wing_rot = (math.radians(-7.0), 0, 0)
static_parts.append(add_box('Aero_Blade', (1.76, 0.35, 0.046), (0.0, wing_y, wing_z),
                            mat_body, bevel=0.014, rot=wing_rot, segments=2))
for sx in (1, -1):
    static_parts.append(add_box('Aero_Endplate', (0.045, 0.44, 0.175),
                                (sx * 0.880, wing_y, wing_z - 0.006),
                                mat_body, bevel=0.011, rot=wing_rot))
    static_parts.append(add_box('Aero_Strut', (0.060, 0.19, 0.165),
                                (sx * 0.50, wing_y + 0.060, wing_z - 0.085),
                                mat_body, bevel=0.010, rot=(math.radians(16), 0, 0)))
    static_parts.append(add_box('Aero_Strut_Base', (0.15, 0.17, 0.022),
                                (sx * 0.50, wing_y + 0.045, body_top_z(wing_y + 0.045) + 0.010),
                                mat_body, bevel=0.007))

# ---------------------------------------------------------------- side details
for sx in (1, -1):
    # mirrors
    static_parts.append(add_box('Retrovisor_Braco', (0.11, 0.060, 0.040),
                                (sx * 0.855, 0.545, 0.945), mat_trim, bevel=0.010))
    static_parts.append(add_box('Retrovisor', (0.165, 0.105, 0.075),
                                (sx * 0.945, 0.535, 0.995), mat_body, bevel=0.026, segments=3))
    static_parts.append(add_box('Retrovisor_Vidro', (0.125, 0.014, 0.052),
                                (sx * 0.945, 0.480, 0.997), mat_glass, bevel=0.006))
    # door handles (two per side -> four-door sedan)
    for hy in (0.30, -0.56):
        hx = sx * (body_side_x(hy, 0.81) + 0.010)
        static_parts.append(add_box('Macaneta', (0.028, 0.135, 0.032),
                                    (hx, hy, 0.805), mat_trim, bevel=0.008))
    # amber side markers behind front wheel
    static_parts.append(add_box('Seta_Lateral', (0.022, 0.095, 0.036),
                                (sx * (body_side_x(0.80, 0.62) + 0.006), 0.80, 0.62),
                                mat_amber, bevel=0.006))
    # door shut line ribbons
    for seam_y in (0.53, -0.285, -0.92):
        zs = [0.255, 0.42, 0.60, 0.75, 0.86]
        verts_l = []
        faces_l = []
        for zz in zs:
            xx = sx * (body_side_x(seam_y, zz) + 0.006)
            verts_l.append((xx, seam_y - 0.0065, zz))
            verts_l.append((xx, seam_y + 0.0065, zz))
        for i in range(len(zs) - 1):
            faces_l.append((i * 2, i * 2 + 1, (i + 1) * 2 + 1, (i + 1) * 2))
        static_parts.append(mesh_from_data('Porta_Friso', verts_l, faces_l, mat_trim, recalc=False))

# ---------------------------------------------------------------- join static body
car_body_joined = join_objects(static_parts, 'Carro_Corpo')
car_body_joined.data.name = 'Carro_Corpo_Mesh'
smooth_obj(car_body_joined, 35)

# ---------------------------------------------------------------- wheels (16-spoke mesh rally wheel)
wheel_parts = []

# tire (hollow revolve so the rim, spokes and brake disc stay visible)
tire = add_tire_x('W_Tire', 0.247, 0.340, 0.225, mat_tire)
smooth_obj(tire, 42)
wheel_parts.append(tire)

# brake disc behind spokes
wheel_parts.append(add_cylinder('W_Brake', 0.185, 0.018, (0.004, 0, 0), mat_metal, axis='X', segments=28))

# dark inner barrel ring
wheel_parts.append(add_ring_x('W_Barrel', 0.205, 0.240, 0.105, 0.045, mat_rim, segments=28))

# polished outer lip ring
wheel_parts.append(add_ring_x('W_Lip', 0.214, 0.252, 0.030, 0.098, mat_rim_lip, segments=32))

# 16 thin spokes
for k in range(16):
    a = k * (2 * math.pi / 16)
    sp = add_box('W_Spoke', (0.022, 0.028, 0.200),
                 (0.096, -math.sin(a) * 0.116, math.cos(a) * 0.116),
                 mat_spoke, bevel=0.006, rot=(a, 0, 0), segments=1)
    wheel_parts.append(sp)
    # secondary split spoke for a denser motorsport mesh look
    a2 = a + math.pi / 16
    sp2 = add_box('W_Spoke2', (0.017, 0.016, 0.135),
                  (0.091, -math.sin(a2) * 0.145, math.cos(a2) * 0.145),
                  mat_spoke, bevel=0.004, rot=(a2, 0, 0), segments=1)
    wheel_parts.append(sp2)

# center hub, cap and 5 lug nuts
wheel_parts.append(add_cylinder('W_Hub', 0.070, 0.050, (0.096, 0, 0), mat_rim_lip,
                                axis='X', segments=24, bevel=0.010))
wheel_parts.append(add_cylinder('W_Center', 0.034, 0.056, (0.112, 0, 0), mat_rim,
                                axis='X', segments=18, bevel=0.006))
for k in range(5):
    a = k * (2 * math.pi / 5) + math.pi / 10
    zz = math.cos(a) * 0.046
    yy = math.sin(a) * 0.046
    wheel_parts.append(add_cylinder('W_Lug', 0.0105, 0.020, (0.124, yy, zz),
                                    mat_rim_lip, axis='X', segments=10))

wheel_ob = join_objects(wheel_parts, 'Roda_Molde')
wheel_ob.data.name = 'Roda_Mesh'
wheel_mesh = wheel_ob.data
smooth_obj(wheel_ob, 38)

wheels = []
for (nm, x, y) in [
    ('Roda_Dianteira_Dir', 0.792, 1.34),
    ('Roda_Traseira_Dir', 0.792, -1.32),
    ('Roda_Dianteira_Esq', -0.792, 1.34),
    ('Roda_Traseira_Esq', -0.792, -1.32),
]:
    w = bpy.data.objects.new(nm, wheel_mesh)
    link_obj(w)
    w.location = (x, y, 0.34)
    if x < 0:
        w.rotation_euler = (0, 0, math.pi)
    wheels.append(w)
bpy.data.objects.remove(wheel_ob, do_unlink=True)

# ---------------------------------------------------------------- root empty
root = bpy.data.objects.new('Carro_Rally', None)
root.empty_display_type = 'PLAIN_AXES'
root.empty_display_size = 0.8
link_obj(root)
for ob in [car_body_joined] + wheels:
    ob.parent = root

# ---------------------------------------------------------------- save + previews + GLB
# deselect all / make sure camera is the front 3/4 one
cam_ob = bpy.data.objects.get('Camera_Carro')
cam_rear = bpy.data.objects.get('Camera_Carro_Traseira')
if cam_ob:
    scene.camera = cam_ob

bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
print('SAVED_BLEND', bpy.data.filepath)

if cam_ob:
    scene.camera = cam_ob
    scene.render.filepath = PREVIEW_FRONT
    bpy.ops.render.render(write_still=True)
if cam_rear:
    scene.camera = cam_rear
    scene.render.filepath = PREVIEW_REAR
    bpy.ops.render.render(write_still=True)

# extra temporary inspection cameras (not saved into the .blend)
def render_temp_view(name, loc, target, ortho_scale=None, lens=62, res=(900, 600)):
    cam_data = bpy.data.cameras.new('tmp_' + name)
    cam = bpy.data.objects.new('tmp_' + name, cam_data)
    scene.collection.objects.link(cam)
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    if ortho_scale is not None:
        cam_data.type = 'ORTHO'
        cam_data.ortho_scale = ortho_scale
    else:
        cam_data.lens = lens
    old_cam = scene.camera
    old_res = (scene.render.resolution_x, scene.render.resolution_y)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.filepath = '/home/wesley/Documentos/rally_preview_' + name + '.png'
    bpy.ops.render.render(write_still=True)
    scene.camera = old_cam
    scene.render.resolution_x, scene.render.resolution_y = old_res
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.cameras.remove(cam_data)

render_temp_view('side', (9.5, 0.0, 0.78), (0, 0, 0.68), ortho_scale=5.5)
render_temp_view('front', (0.0, 10.0, 0.78), (0, 0, 0.68), ortho_scale=3.1)
render_temp_view('top', (0.0, 0.0, 10.0), (0, 0, 0.0), ortho_scale=5.5)

if cam_ob:
    scene.camera = cam_ob
scene.render.resolution_x = 1280
scene.render.resolution_y = 800
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)

# export GLB with only the car selected
deselect_all()
root.select_set(True)
for ob in [car_body_joined] + wheels:
    ob.select_set(True)
bpy.context.view_layer.objects.active = root
bpy.ops.export_scene.gltf(
    filepath=GLB_PATH,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_cameras=False,
    export_lights=False,
)
print('EXPORTED_GLB', GLB_PATH)
print('CAR_VERTS', len(car_body_joined.data.vertices), 'CAR_POLYS', len(car_body_joined.data.polygons))
print('WHEELS', len(wheels), 'WHEEL_VERTS', len(wheel_mesh.vertices))
print('DONE v2')
