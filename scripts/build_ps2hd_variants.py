#!/usr/bin/env python3
"""
Builds the two "PS2-HD" variants (copies, originals untouched):

  public/models/palomino_special.glb -> public/models/palomino_ps2.glb
      root: Palomino_Root -> PalominoPS2_Root
  public/models/v12_goblin.glb       -> public/models/goblin_ps2.glb
      root: Goblin_Root -> GoblinPS2_Root

Style "PS2-HD": low-poly stylised, crisp facets (EdgeSplit by angle ~35 deg),
satin paint, smoked glass, standardised chrome/tyre/caliper response, unified
emissive lamp tones, textures <= 1024 px with a shared colour grade
(+contrast, +saturation, light unsharp) saved as WebP.

Run:
  /home/wesley/blender_install/blender --background --factory-startup \
      --python scripts/build_ps2hd_variants.py

Outputs:
  public/models/palomino_ps2.glb
  public/models/goblin_ps2.glb
  /tmp/opencode/ps2hd/build/*            (intermediate hi-res GLBs)
  /tmp/opencode/ps2hd/*_front.png / *_rear.png  (Cycles check renders)
"""

from __future__ import annotations

import glob
import json
import math
import os
import shutil
import struct
import subprocess

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
MODELS = os.path.join(PROJECT, "public", "models")
OUT_DIR = "/tmp/opencode/ps2hd"
BUILD_DIR = os.path.join(OUT_DIR, "build")

# Shared PS2-HD finish.
EDGE_SPLIT_ANGLE_DEG = 35.0
MAX_TEX_SIZE = 1024
GRADE_CONTRAST = 1.08
GRADE_SATURATION = 1.10
GRADE_UNSHARP = 0.32
WEBP_QUALITY = 85

VARIANTS = [
    {
        "key": "palomino_ps2",
        "src": os.path.join(MODELS, "palomino_special.glb"),
        "dst": os.path.join(MODELS, "palomino_ps2.glb"),
        "old_root": "Palomino_Root",
        "new_root": "PalominoPS2_Root",
        "use_quantize": True,  # no COLOR_0 in the palomino GLB
    },
    {
        "key": "goblin_ps2",
        "src": os.path.join(MODELS, "v12_goblin.glb"),
        "dst": os.path.join(MODELS, "goblin_ps2.glb"),
        "old_root": "Goblin_Root",
        "new_root": "GoblinPS2_Root",
        "use_quantize": False,  # wheels/body carry COLOR_0 (tyre darkening) -> never quantize
    },
]


# ---------------------------------------------------------------------------
# glTF optimization helpers
# ---------------------------------------------------------------------------
def find_gltf_transform() -> str:
    p = shutil.which("gltf-transform")
    if p:
        return p
    cands = sorted(
        glob.glob(os.path.expanduser("~/.npm/_npx/*/node_modules/.bin/gltf-transform")),
        key=os.path.getmtime,
        reverse=True,
    )
    for c in cands:
        if os.path.exists(c):
            return c
    raise RuntimeError("gltf-transform binary not found")


def glb_has_color0(path: str) -> bool:
    with open(path, "rb") as f:
        magic, _version, _length = struct.unpack("<III", f.read(12))
        assert magic == 0x46546C67, "not a GLB"
        chunk_len, chunk_type = struct.unpack("<II", f.read(8))
        assert chunk_type == 0x4E4F534A, "first chunk is not JSON"
        doc = json.loads(f.read(chunk_len).decode("utf-8"))
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            if "COLOR_0" in prim.get("attributes", {}):
                return True
    return False


def glb_info(path: str) -> dict:
    """Lightweight JSON summary for validation logs."""
    with open(path, "rb") as f:
        _magic, _version, length = struct.unpack("<III", f.read(12))
        chunk_len, _chunk_type = struct.unpack("<II", f.read(8))
        doc = json.loads(f.read(chunk_len).decode("utf-8"))
    nodes = [n.get("name", "?") for n in doc.get("nodes", [])]
    mats = [m.get("name", "?") for m in doc.get("materials", [])]
    imgs = [im.get("mimeType", "?") for im in doc.get("images", [])]
    color0_meshes = [
        m.get("name", "?")
        for m in doc.get("meshes", [])
        if any("COLOR_0" in p.get("attributes", {}) for p in m.get("primitives", []))
    ]
    roots = []
    children = {c for n in doc.get("nodes", []) for c in n.get("children", [])}
    for i, n in enumerate(doc.get("nodes", [])):
        if i not in children:
            roots.append(n.get("name", "?"))
    return {
        "bytes": length,
        "roots": roots,
        "nodes": nodes,
        "materials": mats,
        "images": len(imgs),
        "image_mimes": sorted(set(imgs)),
        "color0_meshes": color0_meshes,
    }


# ---------------------------------------------------------------------------
# Texture colour grade (sRGB values, raw Blender pixel buffer = display space)
# ---------------------------------------------------------------------------
def _unsharp_rgb(rgb: np.ndarray, amount: float) -> np.ndarray:
    """Light 3x3 binomial blur unsharp mask on an (H, W, 3) float array."""
    k = np.array([1.0, 2.0, 1.0], dtype=np.float32) / 4.0
    # Separable blur along rows then columns with edge clamping.
    pad = np.pad(rgb, ((0, 0), (1, 1), (0, 0)), mode="edge")
    blur_x = k[0] * pad[:, :-2] + k[1] * pad[:, 1:-1] + k[2] * pad[:, 2:]
    pad_y = np.pad(blur_x, ((1, 1), (0, 0), (0, 0)), mode="edge")
    blur = k[0] * pad_y[:-2] + k[1] * pad_y[1:-1] + k[2] * pad_y[2:]
    return rgb + amount * (rgb - blur)


def grade_rgb_array(rgb: np.ndarray) -> np.ndarray:
    """Apply shared colour grade in display sRGB space; input/output (H,W,3) 0..1."""
    out = (rgb - 0.5) * GRADE_CONTRAST + 0.5
    luma = (out[..., 0:1] * 0.2126 + out[..., 1:2] * 0.7152 + out[..., 2:3] * 0.0722)
    out = luma + (out - luma) * GRADE_SATURATION
    out = _unsharp_rgb(out.astype(np.float32), GRADE_UNSHARP)
    return np.clip(out, 0.0, 1.0)


def base_color_images() -> list[bpy.types.Image]:
    """All images wired into a Principled BSDF Base Color (albedo) slot."""
    found: list[bpy.types.Image] = []
    seen: set[int] = set()
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type != "BSDF_PRINCIPLED":
                continue
            inp = node.inputs.get("Base Color")
            if inp is None or not inp.is_linked:
                continue
            for link in inp.links:
                src = link.from_node
                if src.type == "TEX_IMAGE" and src.image is not None:
                    img = src.image
                    if img.as_pointer() not in seen:
                        seen.add(img.as_pointer())
                        found.append(img)
    return found


def process_texture(img: bpy.types.Image, tag: str) -> bpy.types.Image:
    """Resize to <=1024, colour-grade RGB (keep alpha), save PNG, reload, rewire nodes."""
    w, h = int(img.size[0]), int(img.size[1])
    if w == 0 or h == 0:
        return img
    if max(w, h) > MAX_TEX_SIZE:
        s = MAX_TEX_SIZE / max(w, h)
        new_w, new_h = max(1, int(round(w * s))), max(1, int(round(h * s)))
        img.scale(new_w, new_h)
        w, h = new_w, new_h
    channels = img.channels if img.channels in (1, 3, 4) else 4
    buf = np.empty(w * h * channels, dtype=np.float32)
    img.pixels.foreach_get(buf)
    pixels = buf.reshape(h, w, channels).copy()
    if channels >= 3:
        pixels[..., :3] = grade_rgb_array(pixels[..., :3])
    # Write 4-channel PNG unless the source is greyscale.
    if channels == 1:
        pixels[..., 0] = np.where(
            pixels[..., 0] > 0.5, 1.0, 0.0
        )  # keep masks crisp; colour grade not meaningful on 1ch
    tmp_path = os.path.join(BUILD_DIR, f"tex_{tag}_{img.name.replace(' ', '_')}.png")
    out = bpy.data.images.new(f"__tmp_{tag}_{img.name}", width=w, height=h, alpha=(channels == 4))
    out.colorspace_settings.name = "sRGB"
    out_flat = pixels.astype(np.float32).ravel()
    out.pixels.foreach_set(out_flat)
    out.filepath_raw = tmp_path
    out.file_format = "PNG"
    out.save()
    bpy.data.images.remove(out)

    old_name = img.name
    reloaded = bpy.data.images.load(tmp_path, check_existing=False)
    reloaded.colorspace_settings.name = "sRGB"
    # Rewire every node using the old datablock to the processed one.
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "TEX_IMAGE" and node.image is img:
                node.image = reloaded
    bpy.data.images.remove(img)
    reloaded.name = old_name
    print(
        f"  graded texture {old_name}: {w}x{h} -> {tmp_path} ({os.path.getsize(tmp_path)} B)"
    )
    return reloaded


# ---------------------------------------------------------------------------
# Geometry: crisp PS2-HD facets via EdgeSplit at ~35 degrees
# ---------------------------------------------------------------------------
def apply_ps2_edge_split(angle_deg: float) -> None:
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH":
            continue
        mesh = obj.data
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        # Drop imported custom split normals / sharp flags so the EdgeSplit
        # modifier alone defines the crease pattern.
        try:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        except Exception as exc:  # pragma: no cover - API safety only
            print(f"  custom normals clear skipped on {obj.name}: {exc}")
        if "sharp_edge" in mesh.attributes:
            mesh.attributes.remove(mesh.attributes["sharp_edge"])
        for poly in mesh.polygons:
            poly.use_smooth = True
        mod = obj.modifiers.new("PS2_EdgeSplit", "EDGE_SPLIT")
        mod.split_angle = math.radians(angle_deg)
        mod.use_edge_angle = True
        mod.use_edge_sharp = False
        bpy.ops.object.modifier_apply(modifier=mod.name)
        print(
            f"  edge-split {obj.name}: polys={len(obj.data.polygons)} verts={len(obj.data.vertices)}"
        )


# ---------------------------------------------------------------------------
# One variant pipeline
# ---------------------------------------------------------------------------
def build_variant(cfg: dict) -> None:
    key = cfg["key"]
    src = cfg["src"]
    dst = cfg["dst"]
    print(f"\n=== BUILD {key}: {src} -> {dst}")
    os.makedirs(BUILD_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)

    # 1. Rename root for the dedicated PS2-HD rig detection.
    old_root = bpy.data.objects.get(cfg["old_root"])
    assert old_root is not None, f"root {cfg['old_root']} not found in {src}"
    old_root.name = cfg["new_root"]

    # 2. Goblin: the brakes got a separate material copy on import (no COLOR_0
    #    layer). Rename it to an explicit wheel/caliper material so the runtime
    #    PS2-HD preset can finish it as chrome/caliper without touching the
    #    painted body material (which also covers the vertex-coloured wheels).
    if key == "goblin_ps2":
        brake_mat = bpy.data.materials.get("Goblin_Body.001")
        if brake_mat is not None:
            brake_mat.name = "Goblin_Brake"
            print("  renamed Goblin_Body.001 -> Goblin_Brake")

    # 3. Textures: colour-grade base colour atlases (<=1024) and re-encode PNG.
    albedo_imgs = base_color_images()
    print(f"  base-colour images: {[i.name for i in albedo_imgs]}")
    for i, img in enumerate(albedo_imgs):
        process_texture(img, f"{key}_{i}")

    # 4. Crisp low-poly facets.
    apply_ps2_edge_split(EDGE_SPLIT_ANGLE_DEG)

    # 5. Export intermediate GLB keeping hierarchy, materials and COLOR_0.
    hires = os.path.join(BUILD_DIR, f"{key}_hires.glb")
    bpy.ops.export_scene.gltf(
        filepath=hires,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_vertex_color="ACTIVE",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=False,
    )
    print("  exported hires:", hires, os.path.getsize(hires))

    # 6. glTF-Transform: webp + (quantize only when no COLOR_0) + prune.
    gt = find_gltf_transform()
    webp = os.path.join(BUILD_DIR, f"{key}_webp.glb")
    subprocess.run(
        [gt, "webp", hires, webp, "--quality", str(WEBP_QUALITY)], check=True
    )
    last = webp
    has_color0 = glb_has_color0(hires)
    if cfg["use_quantize"] and not has_color0:
        quant = os.path.join(BUILD_DIR, f"{key}_quant.glb")
        subprocess.run([gt, "quantize", webp, quant], check=True)
        last = quant
    else:
        print(f"  skipping quantize (use_quantize={cfg['use_quantize']}, COLOR_0={has_color0})")
    subprocess.run([gt, "prune", last, dst], check=True)
    print("  exported final:", dst, os.path.getsize(dst))
    info = glb_info(dst)
    print("  final info:", json.dumps(info, ensure_ascii=False))


# ---------------------------------------------------------------------------
# Cycles check renders
# ---------------------------------------------------------------------------
def _look_at(obj, target: Vector) -> None:
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def render_variant(cfg: dict) -> None:
    key = cfg["key"]
    dst = cfg["dst"]
    print(f"\n=== RENDER {key}")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=dst)
    scene = bpy.context.scene

    # Ground + studio lighting.
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
    ground = bpy.context.active_object
    gmat = bpy.data.materials.new("StudioGround")
    gmat.use_nodes = True
    bsdf = next(n for n in gmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.16, 0.17, 0.19, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.55
    ground.data.materials.append(gmat)

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.22, 0.25, 0.30, 1.0)
        bg.inputs[1].default_value = 0.8

    def add_area(name, loc, energy, size, color=(1, 1, 1)):
        data = bpy.data.lights.new(name, "AREA")
        data.energy = energy
        data.size = size
        data.color = color
        ob = bpy.data.objects.new(name, data)
        scene.collection.objects.link(ob)
        ob.location = loc
        _look_at(ob, Vector((0, 0, 0.6)))
        return ob

    add_area("Key", (4.5, -4.5, 5.5), 900, 5.0, (1.0, 0.97, 0.93))
    add_area("Fill", (-4.5, -2.0, 3.0), 350, 5.0, (0.85, 0.92, 1.0))
    add_area("Rim", (0.0, 5.5, 4.0), 600, 4.0, (1.0, 0.95, 0.9))

    sun_data = bpy.data.lights.new("Sun", "SUN")
    sun_data.energy = 2.0
    sun_data.angle = math.radians(8)
    sun = bpy.data.objects.new("Sun", sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(52), 0, math.radians(35))

    cam_data = bpy.data.cameras.new("CheckCam")
    cam_data.lens = 55
    cam = bpy.data.objects.new("CheckCam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.resolution_x = 960
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 24
        scene.cycles.use_denoising = True
        scene.cycles.device = "CPU"
    except Exception as exc:
        print("  cycles unavailable, using workbench:", exc)
        scene.render.engine = "BLENDER_WORKBENCH"

    shots = {
        "front": Vector((3.6, -5.4, 2.1)),
        "rear": Vector((-3.5, 5.2, 2.0)),
    }
    for suffix, pos in shots.items():
        cam.location = pos
        _look_at(cam, Vector((0, 0, 0.55)))
        out_path = os.path.join(OUT_DIR, f"{key}_{suffix}.png")
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        print("  rendered", out_path)


def main() -> None:
    os.makedirs(BUILD_DIR, exist_ok=True)
    for cfg in VARIANTS:
        build_variant(cfg)
    for cfg in VARIANTS:
        render_variant(cfg)
    print("\nALL DONE")


if __name__ == "__main__":
    main()
