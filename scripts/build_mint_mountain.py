#!/usr/bin/env python3
"""
Builds `public/assets/models/mint_mountain_range.glb` — the mountain ridge extracted from the
CC0 "Low Poly Mountain Landscape" diorama (https://mint.gg/free-3d-models/low-poly-mountain-landscape,
CC0 1.0, no attribution required).

The diorama is a single mesh with terrain, lake, cabin, trees and mountains. This script:
  1. Samples the diffuse texture per triangle and selects the neutral grey/white mountain faces
     (above the slab side walls).
  2. Groups those triangles into edge-connected patches (welding vertices by position, because
     flat-shaded glTF vertices are split at hard edges/UV seams) and keeps the largest patch,
     which is the complete horseshoe-shaped mountain ridge with its natural base.
  3. Closes the surface: fills the few tiny holes where scenery intersects the slope, extrudes the
     outer base boundary down to a flat bottom plane (short skirt) and triangulates a bottom cap,
     producing a clean, watertight solid with no open base.
  4. Splits triangles into `stone` (grey rock) and `snow` (bright caps by texture luma), matching
     the material names expected by the horizon mountain ring loader in worldMap.ts.
  5. Re-centres the ridge at the origin, drops its base to z=0, scales it to ~190 m wide, and
     bakes flat normals so the game's low-poly faceted look is preserved.

Source GLB: /tmp/opencode/mtn/mint_landscape.glb
Usage: blender --background --factory-startup --python scripts/build_mint_mountain.py
"""

from __future__ import annotations

import os
from collections import Counter, defaultdict

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

SRC = "/tmp/opencode/mtn/mint_landscape.glb"
OUT = "/home/wesley/Documentos/challenger/public/assets/models/mint_mountain_range.glb"
TARGET_WIDTH = 190.0
SNOW_LUMA_THRESHOLD = 0.80

# Face selection for the mountain patch (texture sampled per triangle).
# The diorama diffuse has green/blue ground and warm cabin/trees; rock and snow are neutral.
NEUTRAL_SAT_MAX = 0.20
NEUTRAL_LUMA_MIN = 0.44
MIN_FACE_CENTROID_Z = -0.22  # excludes the neutral grey-blue slab side walls (z < -0.25)


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    bpy.context.view_layer.update()
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    assert len(objs) == 1, objs
    src = objs[0]
    me = src.data

    img = bpy.data.images.get("diffuse")
    assert img is not None
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    uv_layer = me.uv_layers.active
    assert uv_layer is not None
    uvs = np.array([d.uv[:] for d in uv_layer.data], dtype=np.float32)

    # Per-polygon diffuse colour (mean of its loop UV samples).
    poly_colors: list[np.ndarray] = []
    for p in me.polygons:
        cols = []
        for li in p.loop_indices:
            u, v = uvs[li]
            x = min(w - 1, max(0, int(u * w)))
            y = min(h - 1, max(0, int(v * h)))
            cols.append(px[y, x, :3])
        poly_colors.append(np.mean(cols, axis=0).astype(np.float32))

    mw = src.matrix_world
    world_verts = np.array([tuple(mw @ v.co) for v in me.vertices], dtype=np.float64)

    # Flatten polygons into triangles (source is already triangulated) with face colours.
    tri_verts: list[tuple[int, int, int]] = []
    tri_cols: list[np.ndarray] = []
    for p in me.polygons:
        vs = list(p.vertices)
        c = poly_colors[p.index]
        for k in range(1, len(vs) - 1):
            tri_verts.append((vs[0], vs[k], vs[k + 1]))
            tri_cols.append(c)
    tri_verts_arr = np.array(tri_verts, dtype=np.int64)
    tri_cols_arr = np.array(tri_cols, dtype=np.float32)  # (nt, 3)
    nt = len(tri_verts)

    # Sample colour metrics and geometry per triangle.
    sat = tri_cols_arr.max(axis=1) - tri_cols_arr.min(axis=1)
    luma = tri_cols_arr.mean(axis=1)
    P_tri = world_verts[tri_verts_arr]  # (nt, 3 verts, 3 coords)
    centroid = P_tri.mean(axis=1)
    cross = np.cross(P_tri[:, 1] - P_tri[:, 0], P_tri[:, 2] - P_tri[:, 0])
    area = np.linalg.norm(cross, axis=1) * 0.5

    # Weld vertices by position: glTF flat shading duplicates vertices along seams, so raw index
    # connectivity fragments the diorama into hundreds of unrelated UV/smoothing islands.
    weld_key = np.round(world_verts, 4)
    _, weld_inv = np.unique(weld_key, axis=0, return_inverse=True)
    weld_inv = weld_inv.astype(np.int64)
    n_weld = int(weld_inv.max()) + 1
    weld_sum = np.zeros((n_weld, 3), dtype=np.float64)
    weld_cnt = np.zeros(n_weld, dtype=np.float64)
    np.add.at(weld_sum, weld_inv, world_verts)
    np.add.at(weld_cnt, weld_inv, 1.0)
    weld_pos = weld_sum / weld_cnt[:, None]

    # Candidate mountain triangles: neutral rock/snow colour, above the slab side walls.
    candidate = (
        (sat < NEUTRAL_SAT_MAX)
        & (luma > NEUTRAL_LUMA_MIN)
        & (centroid[:, 2] > MIN_FACE_CENTROID_Z)
        & (area > 1e-12)
    )
    cand_idx = np.where(candidate)[0]
    print(f"Candidate neutral mountain faces: {len(cand_idx)} / {nt}")

    # Connect candidate triangles through shared welded edges.
    edge_faces: dict[tuple[int, int], list[int]] = defaultdict(list)
    tri_weld = weld_inv[tri_verts_arr]
    for fi in cand_idx:
        a, b, c = (int(tri_weld[fi, 0]), int(tri_weld[fi, 1]), int(tri_weld[fi, 2]))
        for u, v in ((a, b), (b, c), (c, a)):
            edge_faces[(u, v) if u < v else (v, u)].append(int(fi))

    parent: dict[int, int] = {int(f): int(f) for f in cand_idx}

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for faces in edge_faces.values():
        for f in faces[1:]:
            union(faces[0], f)

    clusters: dict[int, list[int]] = defaultdict(list)
    for f in cand_idx:
        clusters[find(int(f))].append(int(f))

    # Keep the largest candidate patch (by surface area): the complete mountain ridge.
    def cluster_area(fs: list[int]) -> float:
        return float(area[fs].sum())

    seed_root = max(clusters, key=lambda r: cluster_area(clusters[r]))
    seed_faces = np.array(clusters[seed_root], dtype=np.int64)
    seed_mask = np.zeros(nt, dtype=bool)
    seed_mask[seed_faces] = True
    seed_zmax = float(centroid[seed_faces, 2].max())
    seed_area = float(area[seed_faces].sum())
    print(
        f"Mountain patch: {len(seed_faces)} faces of {len(clusters)} candidate patches, "
        f"area={seed_area:.3f}, zmax={seed_zmax:.3f}"
    )
    assert len(seed_faces) > 1000, "Mountain patch too small"
    assert seed_zmax > 0.25, "Mountain patch does not contain peaks"

    # Compact welded vertices used by the mountain patch.
    used_ids = np.unique(tri_weld[seed_faces].ravel())
    old_to_new = {int(old): i for i, old in enumerate(used_ids)}
    verts: list[tuple[float, float, float]] = [
        (float(weld_pos[i, 0]), float(weld_pos[i, 1]), float(weld_pos[i, 2]))
        for i in used_ids
    ]
    seed_tri_new = np.array(
        [[old_to_new[int(v)] for v in tri_weld[fi]] for fi in seed_faces], dtype=np.int64
    )
    seed_luma = luma[seed_faces]

    # Faces are stored as (i, j, k, material) with CCW winding seen from outside.
    faces: list[tuple[int, int, int, str]] = []
    for tri, lu in zip(seed_tri_new, seed_luma):
        mat = "snow" if float(lu) > SNOW_LUMA_THRESHOLD else "stone"
        faces.append((int(tri[0]), int(tri[1]), int(tri[2]), mat))

    # Boundary edges of the mountain patch from directed half-edges.
    directed = Counter()
    for a, b, c in seed_tri_new:
        directed[(int(a), int(b))] += 1
        directed[(int(b), int(c))] += 1
        directed[(int(c), int(a))] += 1
    bad_edges = [e for e, n in directed.items() if n > 1]
    assert not bad_edges, f"Non-manifold seed edges: {len(bad_edges)}"
    boundary_edges = [(a, b) for (a, b) in directed if (b, a) not in directed]
    print(f"Mountain patch boundary edges: {len(boundary_edges)}")

    # Trace simple boundary loops following the seed winding direction. Some boundary loops pinch
    # at a shared vertex (two boundary curves meeting at one vertex); split those into simple
    # cycles so the bottom cap gets a clean polygon without repeated vertices.
    next_map: dict[int, list[int]] = defaultdict(list)
    for a, b in boundary_edges:
        next_map[a].append(b)
    unused_edges: set[tuple[int, int]] = set(boundary_edges)
    loops: list[list[int]] = []
    while unused_edges:
        a0 = next(iter(unused_edges))[0]
        path_v = [a0]
        path_e: list[tuple[int, int]] = []
        cur = a0
        while True:
            cands = [(cur, x) for x in next_map[cur] if (cur, x) in unused_edges]
            if not cands:
                break
            e = cands[0]
            unused_edges.remove(e)
            path_e.append(e)
            nxt = e[1]
            cur = nxt
            if cur in path_v:
                k = path_v.index(cur)
                loops.append(path_v[k:])
                path_v = path_v[: k + 1]
                path_e = path_e[:k]
            else:
                path_v.append(cur)
    print(f"Boundary loops: {len(loops)} (sizes {[len(l) for l in loops]})")

    def loop_xy_area(loop: list[int]) -> float:
        pts = np.array([verts[v][:2] for v in loop], dtype=np.float64)
        x, y = pts[:, 0], pts[:, 1]
        return float(0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))

    main_i = max(range(len(loops)), key=lambda i: loop_xy_area(loops[i]))
    main_loop = loops[main_i]
    print(f"Main base loop: {len(main_loop)} verts, xy area={loop_xy_area(main_loop):.3f}")

    # 1) Fill the small interior holes (where trees/rocks intersect the slope) with triangle fans.
    for li, loop in enumerate(loops):
        if li == main_i:
            continue
        cx = float(np.mean([verts[v][0] for v in loop]))
        cy = float(np.mean([verts[v][1] for v in loop]))
        cz = float(np.mean([verts[v][2] for v in loop]))
        center = len(verts)
        verts.append((cx, cy, cz))
        n = len(loop)
        for i in range(n):
            a, b = loop[i], loop[(i + 1) % n]
            # Opposite half-edge direction to the seed face across edge a->b.
            faces.append((b, a, center, "stone"))
        print(f"  Filled interior hole {li}: {n} edges at ({cx:.2f},{cy:.2f},{cz:.2f})")

    # 2) Extrude the main base loop down to a flat plane and close the underside with a cap.
    base_z = min(verts[v][2] for v in main_loop)
    btm: dict[int, int] = {}
    for v in main_loop:
        x, y, z = verts[v]
        if abs(z - base_z) < 1e-9:
            btm[v] = v  # already on the base plane: reuse vertex to avoid zero-height faces
        else:
            btm[v] = len(verts)
            verts.append((x, y, base_z))
    n = len(main_loop)
    for i in range(n):
        a = main_loop[i]
        b = main_loop[(i + 1) % n]
        ba, bb = btm[a], btm[b]
        if len({b, a, ba}) == 3:
            faces.append((b, a, ba, "stone"))
        if len({b, ba, bb}) == 3:
            faces.append((b, ba, bb, "stone"))

    # Bottom cap: triangulate the U-shaped footprint polygon (XY projection at base plane).
    cap_poly = [Vector((verts[v][0], verts[v][1], base_z)) for v in main_loop]
    cap_tris = tessellate_polygon([cap_poly])
    print(f"Bottom cap: {len(cap_tris)} triangles, base_z={base_z:.4f}")
    cap_count = 0
    for i, j, k in cap_tris:
        ia, ib, ic = btm[main_loop[i % n]], btm[main_loop[j % n]], btm[main_loop[k % n]]
        pa, pb, pc = np.array(verts[ia]), np.array(verts[ib]), np.array(verts[ic])
        nz = float(np.cross(pb - pa, pc - pa)[2])
        if abs(nz) < 1e-14:
            continue
        if nz > 0.0:  # bottom face must point down (-Z)
            ib, ic = ic, ib
        faces.append((ia, ib, ic, "stone"))
        cap_count += 1
    assert cap_count > 0

    # --- Integrity checks on the closed solid -------------------------------------------
    # Every undirected edge must appear in exactly two faces with opposite directions.
    dir_counter = Counter()
    undir_counter = Counter()
    for a, b, c, _m in faces:
        for u, v in ((a, b), (b, c), (c, a)):
            undir_counter[(min(u, v), max(u, v))] += 1
            dir_counter[(u, v)] += 1
    open_or_nonmanifold = [e for e, c in undir_counter.items() if c != 2]
    inconsistent = [(u, v) for (u, v), c in dir_counter.items() if c != 1 or dir_counter.get((v, u), 0) != 1]
    degenerate = 0
    signed_volume = 0.0
    V_arr = np.array(verts, dtype=np.float64)
    for a, b, c, _m in faces:
        pa, pb, pc = V_arr[a], V_arr[b], V_arr[c]
        signed_volume += float(np.dot(pa, np.cross(pb, pc)))
        if float(np.linalg.norm(np.cross(pb - pa, pc - pa))) < 1e-12:
            degenerate += 1
    signed_volume /= 6.0
    if open_or_nonmanifold or inconsistent:
        for e in open_or_nonmanifold[:10]:
            a, b = e
            print("  BAD EDGE", e, undir_counter[e], V_arr[a], V_arr[b])
        for (u, v) in inconsistent[:10]:
            print("  BAD DIR", (u, v), dir_counter[(u, v)], dir_counter.get((v, u), 0), V_arr[u], V_arr[v])
    print(
        f"Closed-mesh check: faces={len(faces)} edges={len(undir_counter)} "
        f"open/non-manifold={len(open_or_nonmanifold)} inconsistent={len(inconsistent)} "
        f"degenerate={degenerate} signed_volume={signed_volume:.4f}"
    )
    assert not open_or_nonmanifold, f"Mesh still has open/non-manifold edges: {len(open_or_nonmanifold)}"
    assert not inconsistent, f"Mesh has inconsistent winding: {len(inconsistent)}"
    assert signed_volume > 0.0, "Mesh normals are inverted (negative signed volume)"

    # --- Normalize: centre XY, base at z=0, scale to TARGET_WIDTH along X ----------------
    used_v = np.array(sorted({i for f in faces for i in f[:3]}), dtype=np.int64)
    pts = V_arr[used_v]
    mn = pts.min(axis=0)
    mx = pts.max(axis=0)
    length_x = max(1e-6, float(mx[0] - mn[0]))
    scale = TARGET_WIDTH / length_x
    cx = float((mn[0] + mx[0]) * 0.5)
    cy = float((mn[1] + mx[1]) * 0.5)
    print(
        f"Source ridge bbox: x {mn[0]:.3f}..{mx[0]:.3f} y {mn[1]:.3f}..{mx[1]:.3f} "
        f"z {mn[2]:.3f}..{mx[2]:.3f} scale={scale:.3f}"
    )
    local = np.column_stack(
        (
            (V_arr[:, 0] - cx) * scale,
            (V_arr[:, 1] - cy) * scale,
            (V_arr[:, 2] - mn[2]) * scale,
        )
    )
    lmn = local[used_v].min(axis=0)
    lmx = local[used_v].max(axis=0)
    print(
        f"Final bbox: x {lmn[0]:.3f}..{lmx[0]:.3f} y {lmn[1]:.3f}..{lmx[1]:.3f} "
        f"z {lmn[2]:.3f}..{lmx[2]:.3f} size=({lmx[0]-lmn[0]:.2f}, {lmx[1]-lmn[1]:.2f}, {lmx[2]-lmn[2]:.2f})"
    )

    def make_mat(name: str, hex_color: str) -> bpy.types.Material:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        rgb = tuple(int(hex_color.lstrip("#")[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
        bsdf.inputs["Base Color"].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
        bsdf.inputs["Roughness"].default_value = 0.9
        bsdf.inputs["Metallic"].default_value = 0.0
        return mat

    mat_stone = make_mat("stone", "#8b9089")
    mat_snow = make_mat("snow", "#eef2f6")

    # Remove original object, build flat-shaded snow/stone meshes.
    bpy.data.objects.remove(src, do_unlink=True)
    counts = {"stone": 0, "snow": 0}
    for suffix, mat, kind in (("Stone", mat_stone, "stone"), ("Snow", mat_snow, "snow")):
        positions: list[tuple[float, float, float]] = []
        for a, b, c, m in faces:
            if m != kind:
                continue
            for idx in (a, b, c):
                q = local[idx]
                positions.append((float(q[0]), float(q[1]), float(q[2])))
        if not positions:
            continue
        tri_count = len(positions) // 3
        counts[kind] = tri_count
        mesh = bpy.data.meshes.new(f"MintMountain_{suffix}")
        mesh.from_pydata(positions, [], [(i, i + 1, i + 2) for i in range(0, len(positions), 3)])
        mesh.materials.append(mat)
        mesh.update()
        for poly in mesh.polygons:
            poly.use_smooth = False
        obj = bpy.data.objects.new(f"MintMountain_{suffix}", mesh)
        bpy.context.collection.objects.link(obj)
    print(f"Final triangles: stone={counts['stone']} snow={counts['snow']} total={sum(counts.values())}")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=False,
    )
    print(f"Exported {OUT} ({os.path.getsize(OUT)} B)")


if __name__ == "__main__":
    main()
