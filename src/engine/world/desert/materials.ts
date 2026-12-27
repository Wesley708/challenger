// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — shared materials + small canvas/DynamicTexture sign factory
// ————————————————————————————————————————————————————————————————————————————
import {
  Color3,
  DynamicTexture,
  PBRMaterial,
  Scene,
  StandardMaterial,
  Texture,
} from '@babylonjs/core';

export function createVertexColorPBR(
  scene: Scene,
  name: string,
  opts: { twoSided?: boolean; emissive?: boolean; alpha?: number; envIntensity?: number } = {},
): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.White();
  m.roughness = opts.emissive ? 0.6 : 0.94;
  m.metallic = 0.0;
  m.environmentIntensity = opts.envIntensity ?? 0.3;
  m.specularIntensity = 0.12;
  m.maxSimultaneousLights = 4;
  m.fogEnabled = true;
  m.backFaceCulling = !opts.twoSided;
  if (opts.twoSided) m.twoSidedLighting = true;
  if (opts.alpha !== undefined) {
    m.alpha = opts.alpha;
    m.opacityTexture = null;
    m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    m.disableDepthWrite = true;
    m.backFaceCulling = false;
    m.needDepthPrePass = false;
  }
  if (opts.emissive) {
    m.emissiveColor = new Color3(0.55, 0.42, 0.34);
  }
  return m;
}

/** Unlit PBR board: shows its texture at full brightness day/night (neon signs). */
export function createUnlitSignMaterial(scene: Scene, name: string, texture: DynamicTexture): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.unlit = true;
  m.albedoTexture = texture;
  m.opacityTexture = null;
  m.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  m.albedoColor = Color3.White();
  m.roughness = 1.0;
  m.metallic = 0.0;
  m.backFaceCulling = true;
  m.fogEnabled = true;
  return m;
}

/** Draw into a canvas-backed DynamicTexture (512×512 default, crisp text). */
export function makeCanvasTexture(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  hasAlpha = false,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);
  draw(ctx, w, h);
  tex.hasAlpha = hasAlpha;
  tex.gammaSpace = true;
  tex.update(true);
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

/** Standard text/emissive sign material. `selfLit` makes it glow (neon) independent of lights. */
export function createSignMaterial(
  scene: Scene,
  name: string,
  texture: DynamicTexture,
  opts: { emissive?: number; twoSided?: boolean; roughness?: number; selfLit?: boolean } = {},
): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseTexture = texture;
  m.emissiveTexture = texture;
  m.opacityTexture = null;
  m.transparencyMode = StandardMaterial.MATERIAL_OPAQUE;
  const e = opts.emissive ?? 0.85;
  m.emissiveColor = new Color3(e, e, e);
  m.specularColor = new Color3(0.05, 0.05, 0.05);
  m.diffuseColor = new Color3(0.6, 0.6, 0.6);
  m.backFaceCulling = !(opts.twoSided ?? true);
  m.maxSimultaneousLights = 3;
  m.fogEnabled = true;
  if (opts.selfLit) {
    // Self-illuminated board (neon): emissive texture drives the colour at day and night.
    m.disableLighting = true;
    m.emissiveColor = new Color3(1, 1, 1);
  }
  return m;
}
