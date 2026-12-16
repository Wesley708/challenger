"""Headless pure-Python glTF 2.0 (.glb) compiler for scripts/build_i30_hothatch.py.

When Blender CLI is unavailable in the runtime environment, this module provides
exact 3D bmesh/mathutils/bpy geometry execution and exports the full hierarchical,
PBR-materialized Y-up GLB directly to public/models/i30_hothatch.glb and
godot_project/assets/i30_hothatch.glb.
"""

from __future__ import annotations

import json
import math
import os
import pathlib
import shutil
import struct
import sys
import types


class Vector:
    __slots__ = ("x", "y", "z")

    def __init__(self, coords=(0.0, 0.0, 0.0)):
        if isinstance(coords, Vector):
            self.x, self.y, self.z = coords.x, coords.y, coords.z
        else:
            self.x = float(coords[0])
            self.y = float(coords[1])
            self.z = float(coords[2])

    def copy(self) -> "Vector":
        return Vector((self.x, self.y, self.z))

    def __getitem__(self, i: int) -> float:
        return (self.x, self.y, self.z)[i]

    def __iter__(self):
        return iter((self.x, self.y, self.z))

    def __neg__(self) -> "Vector":
        return Vector((-self.x, -self.y, -self.z))

    def __add__(self, o) -> "Vector":
        return Vector((self.x + o.x, self.y + o.y, self.z + o.z))

    def __sub__(self, o) -> "Vector":
        return Vector((self.x - o.x, self.y - o.y, self.z - o.z))

    def __mul__(self, s: float) -> "Vector":
        return Vector((self.x * s, self.y * s, self.z * s))

    def __rmul__(self, s: float) -> "Vector":
        return Vector((self.x * s, self.y * s, self.z * s))

    def __truediv__(self, s: float) -> "Vector":
        return Vector((self.x / s, self.y / s, self.z / s))

    @property
    def length(self) -> float:
        return math.sqrt(self.x * self.x + self.y * self.y + self.z * self.z)

    def normalized(self) -> "Vector":
        ln = self.length
        if ln > 1e-12:
            return Vector((self.x / ln, self.y / ln, self.z / ln))
        return Vector((0.0, 0.0, 1.0))

    def cross(self, o: "Vector") -> "Vector":
        return Vector((
            self.y * o.z - self.z * o.y,
            self.z * o.x - self.x * o.z,
            self.x * o.y - self.y * o.x,
        ))

    def dot(self, o: "Vector") -> float:
        return self.x * o.x + self.y * o.y + self.z * o.z

    def to_track_quat(self, track_axis: str = "Z", up_axis: str = "Y") -> "Quaternion":
        d = self.normalized()
        if track_axis == "-Z":
            z_ax = (-d).normalized()
        else:
            z_ax = d
        up_ref = Vector((0.0, 1.0, 0.0)) if up_axis == "Y" else Vector((0.0, 0.0, 1.0))
        if abs(z_ax.dot(up_ref)) > 0.999:
            up_ref = Vector((1.0, 0.0, 0.0))
        x_ax = up_ref.cross(z_ax).normalized()
        y_ax = z_ax.cross(x_ax).normalized()
        m = (
            (x_ax.x, y_ax.x, z_ax.x),
            (x_ax.y, y_ax.y, z_ax.y),
            (x_ax.z, y_ax.z, z_ax.z),
        )
        return Quaternion.from_matrix3(m)


class Quaternion:
    __slots__ = ("w", "x", "y", "z")

    def __init__(self, w=1.0, x=0.0, y=0.0, z=0.0):
        self.w = float(w)
        self.x = float(x)
        self.y = float(y)
        self.z = float(z)

    @classmethod
    def from_matrix3(cls, m) -> "Quaternion":
        m00, m01, m02 = m[0]
        m10, m11, m12 = m[1]
        m20, m21, m22 = m[2]
        tr = m00 + m11 + m22
        if tr > 0.0:
            s = math.sqrt(tr + 1.0) * 2.0
            w = 0.25 * s
            x = (m21 - m12) / s
            y = (m02 - m20) / s
            z = (m10 - m01) / s
        elif m00 > m11 and m00 > m22:
            s = math.sqrt(1.0 + m00 - m11 - m22) * 2.0
            w = (m21 - m12) / s
            x = 0.25 * s
            y = (m01 + m10) / s
            z = (m02 + m20) / s
        elif m11 > m22:
            s = math.sqrt(1.0 + m11 - m00 - m22) * 2.0
            w = (m02 - m20) / s
            x = (m01 + m10) / s
            y = 0.25 * s
            z = (m12 + m21) / s
        else:
            s = math.sqrt(1.0 + m22 - m00 - m11) * 2.0
            w = (m10 - m01) / s
            x = (m02 + m20) / s
            y = (m12 + m21) / s
            z = 0.25 * s
        return cls(w, x, y, z)

    def __matmul__(self, v: Vector) -> Vector:
        qv = Vector((self.x, self.y, self.z))
        t = 2.0 * qv.cross(v)
        return v + self.w * t + qv.cross(t)

    def to_euler(self) -> "Euler":
        sinr = 2.0 * (self.w * self.x + self.y * self.z)
        cosr = 1.0 - 2.0 * (self.x * self.x + self.y * self.y)
        rx = math.atan2(sinr, cosr)
        sinp = max(-1.0, min(1.0, 2.0 * (self.w * self.y - self.z * self.x)))
        ry = math.asin(sinp)
        siny = 2.0 * (self.w * self.z + self.x * self.y)
        cosy = 1.0 - 2.0 * (self.y * self.y + self.z * self.z)
        rz = math.atan2(siny, cosy)
        return Euler((rx, ry, rz), "XYZ")


class Matrix:
    def __init__(self, rows):
        self.rows = tuple(tuple(float(v) for v in r) for r in rows)

    @classmethod
    def Rotation(cls, angle: float, size: int, axis: str):
        c = math.cos(angle)
        s = math.sin(angle)
        if axis == "X":
            r = ((1.0, 0.0, 0.0), (0.0, c, -s), (0.0, s, c))
        elif axis == "Y":
            r = ((c, 0.0, s), (0.0, 1.0, 0.0), (-s, 0.0, c))
        else:
            r = ((c, -s, 0.0), (s, c, 0.0), (0.0, 0.0, 1.0))
        return cls(r)

    def __matmul__(self, v: Vector) -> Vector:
        r = self.rows
        return Vector((
            r[0][0] * v.x + r[0][1] * v.y + r[0][2] * v.z,
            r[1][0] * v.x + r[1][1] * v.y + r[1][2] * v.z,
            r[2][0] * v.x + r[2][1] * v.y + r[2][2] * v.z,
        ))


class Euler:
    def __init__(self, xyz=(0.0, 0.0, 0.0), order="XYZ"):
        self.x = float(xyz[0])
        self.y = float(xyz[1])
        self.z = float(xyz[2])
        self.order = order

    def to_quaternion_gltf_yup(self) -> list[float]:
        # Blender XYZ Euler -> glTF Y-up rotation quaternion (basis swap (x, y, z) -> (x, z, -y))
        cx, sx = math.cos(self.x * 0.5), math.sin(self.x * 0.5)
        cy, sy = math.cos(self.y * 0.5), math.sin(self.y * 0.5)
        cz, sz = math.cos(self.z * 0.5), math.sin(self.z * 0.5)
        # Intrinsic XYZ in Blender
        w = cx * cy * cz - sx * sy * sz
        bx = sx * cy * cz + cx * sy * sz
        by = cx * sy * cz - sx * cy * sz
        bz = cx * cy * sz + sx * sy * cz
        # Transform vector component of quaternion by (x, y, z) -> (x, z, -y)
        return [bx, bz, -by, w]


class BMVert:
    __slots__ = ("co", "index")

    def __init__(self, co, index: int):
        self.co = Vector(co)
        self.index = index


class BMFace:
    __slots__ = ("verts", "material_index")

    def __init__(self, verts, material_index: int = 0):
        self.verts = list(verts)
        self.material_index = material_index


class BMVertSeq(list):
    def __init__(self, bm):
        super().__init__()
        self._bm = bm

    def new(self, co) -> BMVert:
        v = BMVert(co, len(self))
        self.append(v)
        return v


class BMFaceSeq(list):
    def new(self, verts) -> BMFace:
        f = BMFace(verts)
        self.append(f)
        return f


class BMesh:
    def __init__(self):
        self.verts = BMVertSeq(self)
        self.faces = BMFaceSeq()

    def normal_update(self):
        pass

    def free(self):
        pass

    def to_mesh(self, mesh_data: "MeshData"):
        mesh_data.vertices = [v.co.copy() for v in self.verts]
        v_to_idx = {id(v): i for i, v in enumerate(self.verts)}
        mesh_data.polygons = [
            PolygonData([v_to_idx[id(v)] for v in f.verts], f.material_index)
            for f in self.faces
            if len(f.verts) >= 3
        ]


def _face_normal(verts: list[BMVert]) -> Vector:
    if len(verts) < 3:
        return Vector((0.0, 0.0, 1.0))
    n = Vector((0.0, 0.0, 0.0))
    for i in range(len(verts)):
        a = verts[i].co
        b = verts[(i + 1) % len(verts)].co
        n = n + Vector((
            (a.y - b.y) * (a.z + b.z),
            (a.z - b.z) * (a.x + b.x),
            (a.x - b.x) * (a.y + b.y),
        ))
    return n.normalized()


def bm_create_cube(bm: BMesh, size: float = 1.0):
    h = size * 0.5
    coords = [
        (-h, -h, -h),
        (h, -h, -h),
        (h, h, -h),
        (-h, h, -h),
        (-h, -h, h),
        (h, -h, h),
        (h, h, h),
        (-h, h, h),
    ]
    vs = [bm.verts.new(c) for c in coords]
    faces = [
        (0, 3, 2, 1),  # -Z
        (4, 5, 6, 7),  # +Z
        (0, 1, 5, 4),  # -Y
        (1, 2, 6, 5),  # +X
        (2, 3, 7, 6),  # +Y
        (3, 0, 4, 7),  # -X
    ]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    return {"verts": vs}


def bm_create_cone(
    bm: BMesh,
    cap_ends: bool = True,
    segments: int = 8,
    radius1: float = 1.0,
    radius2: float = 1.0,
    depth: float = 1.0,
):
    hz = depth * 0.5
    bot = []
    top = []
    for k in range(segments):
        a = 2.0 * math.pi * k / segments
        ca, sa = math.cos(a), math.sin(a)
        bot.append(bm.verts.new((radius1 * ca, radius1 * sa, -hz)))
        top.append(bm.verts.new((radius2 * ca, radius2 * sa, hz)))
    for k in range(segments):
        kn = (k + 1) % segments
        bm.faces.new([bot[k], bot[kn], top[kn], top[k]])
    if cap_ends:
        bm.faces.new(list(reversed(bot)))
        bm.faces.new(list(top))
    return {"verts": bot + top}


def bm_scale(bm: BMesh, vec=(1.0, 1.0, 1.0), verts=None):
    sx, sy, sz = float(vec[0]), float(vec[1]), float(vec[2])
    target = verts if verts is not None else bm.verts
    for v in target:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))


def bm_translate(bm: BMesh, vec=(0.0, 0.0, 0.0), verts=None):
    tx, ty, tz = float(vec[0]), float(vec[1]), float(vec[2])
    target = verts if verts is not None else bm.verts
    for v in target:
        v.co = Vector((v.co.x + tx, v.co.y + ty, v.co.z + tz))


def bm_rotate(bm: BMesh, cent=(0.0, 0.0, 0.0), matrix=None, verts=None):
    c = Vector(cent)
    target = verts if verts is not None else bm.verts
    if matrix is None:
        return
    for v in target:
        v.co = c + (matrix @ (v.co - c))


def bm_remove_doubles(bm: BMesh, verts=None, dist: float = 0.0001):
    cell_size = max(float(dist), 1e-6)
    inv = 1.0 / cell_size
    buckets: dict[tuple[int, int, int], list[BMVert]] = {}
    remap: dict[int, BMVert] = {}

    for v in bm.verts:
        gx = int(math.floor(v.co.x * inv))
        gy = int(math.floor(v.co.y * inv))
        gz = int(math.floor(v.co.z * inv))
        found = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    for cand in buckets.get((gx + dx, gy + dy, gz + dz), ()):
                        if (cand.co - v.co).length <= dist:
                            found = cand
                            break
                    if found is not None:
                        break
                if found is not None:
                    break
            if found is not None:
                break
        if found is None:
            found = v
            buckets.setdefault((gx, gy, gz), []).append(v)
        remap[id(v)] = found

    unique_verts = []
    seen = set()
    for v in bm.verts:
        r = remap[id(v)]
        if id(r) not in seen:
            seen.add(id(r))
            r.index = len(unique_verts)
            unique_verts.append(r)

    new_faces = BMFaceSeq()
    for f in bm.faces:
        mapped = []
        for v in f.verts:
            rv = remap[id(v)]
            if not mapped or id(mapped[-1]) != id(rv):
                mapped.append(rv)
        if len(mapped) > 1 and id(mapped[0]) == id(mapped[-1]):
            mapped.pop()
        if len(mapped) >= 3:
            new_faces.append(BMFace(mapped, f.material_index))

    bm.verts = BMVertSeq(bm)
    bm.verts.extend(unique_verts)
    bm.faces = new_faces


def bm_recalc_face_normals(bm: BMesh, faces=None):
    target_faces = faces if faces is not None else bm.faces
    if not target_faces:
        return
    # Build edge -> list of (face_idx, edge_dir_forward)
    face_ids = {id(f): i for i, f in enumerate(target_faces)}
    edge_map: dict[tuple[int, int], list[tuple[int, int, int]]] = {}
    for fi, f in enumerate(target_faces):
        n = len(f.verts)
        for k in range(n):
            a = id(f.verts[k])
            b = id(f.verts[(k + 1) % n])
            key = (a, b) if a < b else (b, a)
            edge_map.setdefault(key, []).append((fi, a, b))

    visited = [False] * len(target_faces)
    for start in range(len(target_faces)):
        if visited[start]:
            continue
        comp = [start]
        visited[start] = True
        queue = [start]
        while queue:
            cur = queue.pop(0)
            cf = target_faces[cur]
            n = len(cf.verts)
            for k in range(n):
                a = id(cf.verts[k])
                b = id(cf.verts[(k + 1) % n])
                key = (a, b) if a < b else (b, a)
                for nfi, na, nb in edge_map.get(key, ()):
                    if not visited[nfi]:
                        # Consistent manifold faces traverse shared edge in opposite directions
                        if na == a and nb == b:
                            target_faces[nfi].verts.reverse()
                        visited[nfi] = True
                        comp.append(nfi)
                        queue.append(nfi)

        # Orient component outward using signed volume relative to component centroid
        cx = cy = cz = 0.0
        cnt = 0
        for fi in comp:
            for v in target_faces[fi].verts:
                cx += v.co.x
                cy += v.co.y
                cz += v.co.z
                cnt += 1
        if cnt > 0:
            center = Vector((cx / cnt, cy / cnt, cz / cnt))
            vol = 0.0
            is_closed = True
            for fi in comp:
                vs = target_faces[fi].verts
                for k in range(len(vs)):
                    a = id(vs[k])
                    b = id(vs[(k + 1) % len(vs)])
                    key = (a, b) if a < b else (b, a)
                    if len(edge_map.get(key, ())) < 2:
                        is_closed = False
                v0 = vs[0].co - center
                for k in range(1, len(vs) - 1):
                    v1 = vs[k].co - center
                    v2 = vs[k + 1].co - center
                    vol += v0.dot(v1.cross(v2))
            if is_closed and vol < 0.0:
                for fi in comp:
                    target_faces[fi].verts.reverse()


class PolygonData:
    __slots__ = ("vertices", "material_index", "use_smooth")

    def __init__(self, vertices: list[int], material_index: int = 0):
        self.vertices = vertices
        self.material_index = material_index
        self.use_smooth = False


class MeshData:
    def __init__(self, name: str):
        self.name = name
        self.vertices: list[Vector] = []
        self.polygons: list[PolygonData] = []
        self.materials: list["MaterialData"] = []
        self.use_auto_smooth = False
        self.auto_smooth_angle = math.radians(30.0)


class SolidifyModifier:
    def __init__(self, name: str):
        self.name = name
        self.type = "SOLIDIFY"
        self.thickness = 0.01
        self.offset = -1.0


class ModifierCollection(list):
    def new(self, name: str, type: str):
        mod = SolidifyModifier(name)
        self.append(mod)
        return mod


class SceneObject:
    def __init__(self, name: str, data=None):
        self.name = name
        self.data = data
        self.type = "MESH" if isinstance(data, MeshData) else "EMPTY"
        self._location = Vector((0.0, 0.0, 0.0))
        self._rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        self.parent: "SceneObject | None" = None
        self.modifiers = ModifierCollection()
        self.empty_display_type = "PLAIN_AXES"
        self.empty_display_size = 0.12

    @property
    def location(self) -> Vector:
        return self._location

    @location.setter
    def location(self, val):
        self._location = Vector(val)

    @property
    def rotation_euler(self) -> Euler:
        return self._rotation_euler

    @rotation_euler.setter
    def rotation_euler(self, val):
        self._rotation_euler = val if isinstance(val, Euler) else Euler(val, "XYZ")


class MaterialInput:
    def __init__(self, default_value=0.0):
        self.default_value = default_value


class PrincipledBSDFNode:
    def __init__(self):
        self.inputs = {
            "Base Color": MaterialInput((0.8, 0.8, 0.8, 1.0)),
            "Metallic": MaterialInput(0.0),
            "Roughness": MaterialInput(0.5),
            "Clearcoat": MaterialInput(0.0),
            "Clearcoat Roughness": MaterialInput(0.03),
            "Emission": MaterialInput((0.0, 0.0, 0.0, 1.0)),
            "Emission Strength": MaterialInput(0.0),
            "Alpha": MaterialInput(1.0),
            "Specular": MaterialInput(0.5),
        }


class MaterialData:
    def __init__(self, name: str):
        self.name = name
        self.use_nodes = True
        self.use_backface_culling = True
        self.blend_method = "OPAQUE"
        bsdf = PrincipledBSDFNode()
        self.node_tree = types.SimpleNamespace(nodes={"Principled BSDF": bsdf})


def _apply_solidify(mesh: MeshData, thickness: float, offset: float) -> MeshData:
    out = MeshData(mesh.name)
    out.materials = list(mesh.materials)
    out.use_auto_smooth = mesh.use_auto_smooth
    out.auto_smooth_angle = mesh.auto_smooth_angle

    n_v = len(mesh.vertices)
    v_normals = [Vector((0.0, 0.0, 0.0)) for _ in range(n_v)]
    for poly in mesh.polygons:
        if len(poly.vertices) < 3:
            continue
        p0 = mesh.vertices[poly.vertices[0]]
        p1 = mesh.vertices[poly.vertices[1]]
        p2 = mesh.vertices[poly.vertices[2]]
        fn = (p1 - p0).cross(p2 - p0).normalized()
        for vi in poly.vertices:
            v_normals[vi] = v_normals[vi] + fn
    v_normals = [vn.normalized() if vn.length > 1e-9 else Vector((0.0, 0.0, 1.0)) for vn in v_normals]

    # offset = -1.0 -> outer stays at 0, inner shifts by -thickness
    d_outer = thickness * max(0.0, (1.0 + offset) * 0.5)
    d_inner = thickness * min(0.0, (offset - 1.0) * 0.5)

    out.vertices = [mesh.vertices[i] + v_normals[i] * d_outer for i in range(n_v)]
    out.vertices.extend(mesh.vertices[i] + v_normals[i] * d_inner for i in range(n_v))

    edge_counts: dict[tuple[int, int], int] = {}
    dir_edges: list[tuple[int, int, int]] = []
    for poly in mesh.polygons:
        p_outer = PolygonData(list(poly.vertices), poly.material_index)
        p_outer.use_smooth = poly.use_smooth
        out.polygons.append(p_outer)

        p_inner = PolygonData([vi + n_v for vi in reversed(poly.vertices)], poly.material_index)
        p_inner.use_smooth = poly.use_smooth
        out.polygons.append(p_inner)

        m = len(poly.vertices)
        for k in range(m):
            a = poly.vertices[k]
            b = poly.vertices[(k + 1) % m]
            key = (a, b) if a < b else (b, a)
            edge_counts[key] = edge_counts.get(key, 0) + 1
            dir_edges.append((a, b, poly.material_index))

    for a, b, mat_i in dir_edges:
        key = (a, b) if a < b else (b, a)
        if edge_counts.get(key, 0) == 1:
            rim = PolygonData([b, a, a + n_v, b + n_v], mat_i)
            out.polygons.append(rim)

    return out


def export_glb_scene(objects: list[SceneObject], materials: list[MaterialData], glb_path: str):
    bin_buf = bytearray()
    buffer_views = []
    accessors = []

    def add_bytes(raw: bytes, target: int) -> int:
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        offset = len(bin_buf)
        bin_buf.extend(raw)
        bv_idx = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": offset,
            "byteLength": len(raw),
            "target": target,
        })
        return bv_idx

    gltf_materials = []
    mat_idx_map: dict[int, int] = {}
    used_emissive_ext = False
    for m in materials:
        if id(m) in mat_idx_map:
            continue
        mat_idx_map[id(m)] = len(gltf_materials)
        bsdf = m.node_tree.nodes["Principled BSDF"]
        bc = bsdf.inputs["Base Color"].default_value
        met = float(bsdf.inputs["Metallic"].default_value)
        rgh = float(bsdf.inputs["Roughness"].default_value)
        em = bsdf.inputs["Emission"].default_value
        em_s = float(bsdf.inputs["Emission Strength"].default_value)
        alpha = float(bsdf.inputs["Alpha"].default_value)

        gm: dict = {
            "name": m.name,
            "pbrMetallicRoughness": {
                "baseColorFactor": [float(bc[0]), float(bc[1]), float(bc[2]), alpha],
                "metallicFactor": met,
                "roughnessFactor": rgh,
            },
        }
        if not m.use_backface_culling:
            gm["doubleSided"] = True
        if alpha < 0.999 or m.blend_method == "BLEND":
            gm["alphaMode"] = "BLEND"
        if em_s > 0.0 and (em[0] > 0 or em[1] > 0 or em[2] > 0):
            gm["emissiveFactor"] = [float(em[0]), float(em[1]), float(em[2])]
            if abs(em_s - 1.0) > 1e-4:
                used_emissive_ext = True
                gm["extensions"] = {
                    "KHR_materials_emissive_strength": {"emissiveStrength": em_s}
                }
        gltf_materials.append(gm)

    gltf_meshes = []
    mesh_idx_map: dict[int, int] = {}

    for obj in objects:
        if obj.type != "MESH" or obj.data is None:
            continue
        mesh = obj.data
        for mod in obj.modifiers:
            if mod.type == "SOLIDIFY":
                mesh = _apply_solidify(mesh, mod.thickness, mod.offset)

        # Convert Blender Z-up (x, y, z) to glTF Y-up (x, z, -y)
        verts_yup = [Vector((v.x, v.z, -v.y)) for v in mesh.vertices]

        # Group polygons by material_index
        by_mat: dict[int, list[PolygonData]] = {}
        for p in mesh.polygons:
            if len(p.vertices) < 3:
                continue
            by_mat.setdefault(p.material_index, []).append(p)

        # Precompute per-polygon normals & optional vertex smooth normals
        poly_normals: dict[int, Vector] = {}
        vert_polys: dict[int, list[int]] = {}
        for pi, p in enumerate(mesh.polygons):
            if len(p.vertices) < 3:
                continue
            a = verts_yup[p.vertices[0]]
            b = verts_yup[p.vertices[1]]
            c = verts_yup[p.vertices[2]]
            fn = (b - a).cross(c - a)
            ln = fn.length
            poly_normals[pi] = fn / ln if ln > 1e-12 else Vector((0.0, 1.0, 0.0))
            for vi in p.vertices:
                vert_polys.setdefault(vi, []).append(pi)

        poly_to_idx = {id(p): i for i, p in enumerate(mesh.polygons)}
        cos_thresh = math.cos(mesh.auto_smooth_angle) if mesh.use_auto_smooth else 1.0

        primitives = []
        for mat_slot, polys in sorted(by_mat.items()):
            pos_floats = []
            norm_floats = []
            indices = []
            min_p = [float("inf"), float("inf"), float("inf")]
            max_p = [float("-inf"), float("-inf"), float("-inf")]

            for p in polys:
                pi = poly_to_idx[id(p)]
                fn = poly_normals[pi]
                tri_verts = []
                for vi in p.vertices:
                    vp = verts_yup[vi]
                    if p.use_smooth and mesh.use_auto_smooth:
                        acc = Vector((0.0, 0.0, 0.0))
                        for opi in vert_polys.get(vi, ()):
                            on = poly_normals[opi]
                            if fn.dot(on) >= cos_thresh:
                                acc = acc + on
                        nrm = acc.normalized() if acc.length > 1e-9 else fn
                    else:
                        nrm = fn
                    v_out_idx = len(pos_floats) // 3
                    pos_floats.extend((vp.x, vp.y, vp.z))
                    norm_floats.extend((nrm.x, nrm.y, nrm.z))
                    if vp.x < min_p[0]: min_p[0] = vp.x
                    if vp.y < min_p[1]: min_p[1] = vp.y
                    if vp.z < min_p[2]: min_p[2] = vp.z
                    if vp.x > max_p[0]: max_p[0] = vp.x
                    if vp.y > max_p[1]: max_p[1] = vp.y
                    if vp.z > max_p[2]: max_p[2] = vp.z
                    tri_verts.append(v_out_idx)

                for k in range(1, len(tri_verts) - 1):
                    indices.extend((tri_verts[0], tri_verts[k], tri_verts[k + 1]))

            if not indices:
                continue

            v_count = len(pos_floats) // 3
            pos_raw = struct.pack(f"<{len(pos_floats)}f", *pos_floats)
            norm_raw = struct.pack(f"<{len(norm_floats)}f", *norm_floats)
            bv_pos = add_bytes(pos_raw, 34962)
            bv_norm = add_bytes(norm_raw, 34962)

            acc_pos = len(accessors)
            accessors.append({
                "bufferView": bv_pos,
                "componentType": 5126,
                "count": v_count,
                "type": "VEC3",
                "min": min_p,
                "max": max_p,
            })
            acc_norm = len(accessors)
            accessors.append({
                "bufferView": bv_norm,
                "componentType": 5126,
                "count": v_count,
                "type": "VEC3",
            })

            if v_count <= 65535:
                idx_raw = struct.pack(f"<{len(indices)}H", *indices)
                comp_type = 5123
            else:
                idx_raw = struct.pack(f"<{len(indices)}I", *indices)
                comp_type = 5125
            bv_idx = add_bytes(idx_raw, 34963)
            acc_idx = len(accessors)
            accessors.append({
                "bufferView": bv_idx,
                "componentType": comp_type,
                "count": len(indices),
                "type": "SCALAR",
            })

            prim = {
                "attributes": {
                    "POSITION": acc_pos,
                    "NORMAL": acc_norm,
                },
                "indices": acc_idx,
            }
            if 0 <= mat_slot < len(mesh.materials):
                m_obj = mesh.materials[mat_slot]
                if id(m_obj) in mat_idx_map:
                    prim["material"] = mat_idx_map[id(m_obj)]
            primitives.append(prim)

        if primitives:
            mesh_idx_map[id(obj)] = len(gltf_meshes)
            gltf_meshes.append({"name": mesh.name, "primitives": primitives})

    # Build node tree
    gltf_nodes = []
    obj_to_node = {id(o): idx for idx, o in enumerate(objects)}
    children_map: dict[int, list[int]] = {}
    root_indices: list[int] = []

    for idx, obj in enumerate(objects):
        node: dict = {"name": obj.name}
        lx, ly, lz = float(obj.location.x), float(obj.location.y), float(obj.location.z)
        # Convert translation to Y-up (x, z, -y)
        tx, ty, tz = lx, lz, -ly
        if abs(tx) > 1e-7 or abs(ty) > 1e-7 or abs(tz) > 1e-7:
            node["translation"] = [tx, ty, tz]
        rx, ry, rz = obj.rotation_euler.x, obj.rotation_euler.y, obj.rotation_euler.z
        if abs(rx) > 1e-7 or abs(ry) > 1e-7 or abs(rz) > 1e-7:
            node["rotation"] = obj.rotation_euler.to_quaternion_gltf_yup()
        if id(obj) in mesh_idx_map:
            node["mesh"] = mesh_idx_map[id(obj)]
        gltf_nodes.append(node)
        if obj.parent is not None and id(obj.parent) in obj_to_node:
            p_idx = obj_to_node[id(obj.parent)]
            children_map.setdefault(p_idx, []).append(idx)
        else:
            root_indices.append(idx)

    for p_idx, ch in children_map.items():
        gltf_nodes[p_idx]["children"] = ch

    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    gltf: dict = {
        "asset": {"version": "2.0", "generator": "HotHatch Headless GLB Exporter"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": root_indices}],
        "nodes": gltf_nodes,
        "meshes": gltf_meshes,
        "materials": gltf_materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }
    if used_emissive_ext:
        gltf["extensionsUsed"] = ["KHR_materials_emissive_strength"]

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    json_chunk = struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    bin_chunk = struct.pack("<II", len(bin_buf), 0x004E4942) + bytes(bin_buf)

    os.makedirs(os.path.dirname(glb_path), exist_ok=True)
    with open(glb_path, "wb") as f:
        f.write(header)
        f.write(json_chunk)
        f.write(bin_chunk)


def run_build_and_export():
    created_materials: list[MaterialData] = []
    created_objects: list[SceneObject] = []

    def new_material(name: str) -> MaterialData:
        m = MaterialData(name)
        created_materials.append(m)
        return m

    def new_object(name: str, data=None) -> SceneObject:
        o = SceneObject(name, data)
        return o

    def link_obj(obj: SceneObject):
        if obj not in created_objects:
            created_objects.append(obj)

    def clear_data():
        created_materials.clear()
        created_objects.clear()

    def export_gltf(filepath: str, **_kwargs):
        export_glb_scene(created_objects, created_materials, filepath)

    mathutils_mod = types.ModuleType("mathutils")
    mathutils_mod.Vector = Vector
    mathutils_mod.Matrix = Matrix
    mathutils_mod.Euler = Euler
    mathutils_mod.Quaternion = Quaternion

    bmesh_mod = types.ModuleType("bmesh")
    bmesh_mod.new = BMesh
    bmesh_mod.ops = types.SimpleNamespace(
        create_cube=bm_create_cube,
        create_cone=bm_create_cone,
        scale=bm_scale,
        translate=bm_translate,
        rotate=bm_rotate,
        remove_doubles=bm_remove_doubles,
        recalc_face_normals=bm_recalc_face_normals,
    )

    bpy_mod = types.ModuleType("bpy")
    bpy_mod.data = types.SimpleNamespace(
        materials=types.SimpleNamespace(new=new_material),
        meshes=types.SimpleNamespace(new=lambda name: MeshData(name)),
        objects=types.SimpleNamespace(new=new_object),
        worlds=types.SimpleNamespace(new=lambda n: None),
        cameras=types.SimpleNamespace(new=lambda n: None),
        lights=types.SimpleNamespace(new=lambda n, type=None: None),
        collections=types.SimpleNamespace(new=lambda n: None),
    )
    bpy_mod.context = types.SimpleNamespace(
        collection=types.SimpleNamespace(objects=types.SimpleNamespace(link=link_obj)),
    )
    bpy_mod.ops = types.SimpleNamespace(
        wm=types.SimpleNamespace(save_as_mainfile=lambda filepath: None),
        export_scene=types.SimpleNamespace(gltf=export_gltf),
        object=types.SimpleNamespace(select_all=lambda action="SELECT": None, delete=clear_data),
    )

    sys.modules["bpy"] = bpy_mod
    sys.modules["bmesh"] = bmesh_mod
    sys.modules["mathutils"] = mathutils_mod

    script_path = pathlib.Path(__file__).resolve().parent / "build_i30_hothatch.py"
    ns = {"__file__": str(script_path), "__name__": "headless_build"}
    exec(script_path.read_text(encoding="utf-8"), ns)

    clear_data()
    mats = ns["create_materials"]()
    car_root = ns["create_empty"]("HotHatch_i30_Root", (0, 0, 0))
    body_group, _ = ns["build_body_and_panels"](mats, car_root)
    int_group = ns["build_interior"](mats, car_root)
    mech_group = ns["build_chassis_engine_drivetrain"](mats, car_root)
    ns["build_suspension_and_wheels"](mats, car_root)

    for grp in (body_group, int_group, mech_group):
        grp.location.z = -0.035

    total_verts = sum(len(o.data.vertices) for o in created_objects if o.type == "MESH")
    total_faces = sum(len(o.data.polygons) for o in created_objects if o.type == "MESH")

    glb_path = os.path.abspath("public/models/i30_hothatch.glb")
    godot_glb_path = os.path.abspath("godot_project/assets/i30_hothatch.glb")
    export_gltf(glb_path)
    os.makedirs(os.path.dirname(godot_glb_path), exist_ok=True)
    shutil.copyfile(glb_path, godot_glb_path)
    print(f"HEADLESS_EXPORT_OK verts={total_verts} faces={total_faces} bytes={os.path.getsize(glb_path)}")


if __name__ == "__main__":
    run_build_and_export()
