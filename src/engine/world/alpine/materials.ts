// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — shared materials + small canvas/DynamicTexture factories
// (everything procedural; no files added to public/assets)
// ————————————————————————————————————————————————————————————————————————————
import {
  Color3,
  DynamicTexture,
  PBRMaterial,
  Scene,
  StandardMaterial,
  Texture,
} from '@babylonjs/core';

/** Shared flat-shaded, vertex-coloured PBR material for almost every alpine prop. */
export function createVertexColorPBR(
  scene: Scene,
  name: string,
  opts: { twoSided?: boolean; envIntensity?: number; roughness?: number } = {},
): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.White();
  m.roughness = opts.roughness ?? 0.93;
  m.metallic = 0.0;
  m.environmentIntensity = opts.envIntensity ?? 0.32;
  m.specularIntensity = 0.12;
  m.maxSimultaneousLights = 4;
  m.fogEnabled = true;
  m.backFaceCulling = !opts.twoSided;
  if (opts.twoSided) m.twoSidedLighting = true;
  return m;
}

/**
 * Warm window / lantern glow: emissive amber that stays lit when the day/night
 * cycle dims the sun. Vertex colours are ignored by the emissive term, so every
 * pane in this mesh glows the same hue (colour variation comes from the tint).
 */
export function createGlowPBR(scene: Scene, name: string, hex: string, intensity = 1.0): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.FromHexString('#2a1c0e').toLinearSpace();
  m.emissiveColor = Color3.FromHexString(hex).toLinearSpace();
  m.emissiveIntensity = intensity;
  m.roughness = 0.55;
  m.metallic = 0.0;
  m.environmentIntensity = 0.1;
  m.specularIntensity = 0.05;
  m.maxSimultaneousLights = 2;
  m.fogEnabled = true;
  m.backFaceCulling = false;
  return m;
}

/** Translucent glazed-ice PBR (ice arch & plaques): pale blue, glossy, self-luminous. */
export function createIcePBR(scene: Scene, name: string, alpha = 0.74): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.White();
  m.roughness = 0.09;
  m.metallic = 0.05;
  m.environmentIntensity = 0.85;
  m.specularIntensity = 0.9;
  m.emissiveColor = Color3.FromHexString('#2f6f9c').toLinearSpace();
  m.emissiveIntensity = 0.34;
  m.maxSimultaneousLights = 3;
  m.fogEnabled = true;
  m.backFaceCulling = false;
  m.twoSidedLighting = true;
  m.alpha = alpha;
  m.opacityTexture = null;
  m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  m.disableDepthWrite = true;
  m.needDepthPrePass = true;
  m.separateCullingPass = true;
  return m;
}

/** Cheap unlit translucent material for snowflakes (pure white, no lighting cost). */
export function createSnowflakeMat(scene: Scene, name: string, alpha = 0.86): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.emissiveColor = new Color3(0.95, 0.97, 1.0);
  m.diffuseColor = new Color3(0, 0, 0);
  m.specularColor = new Color3(0, 0, 0);
  m.opacityTexture = null;
  m.alpha = alpha;
  m.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  m.backFaceCulling = false;
  m.disableDepthWrite = true;
  m.fogEnabled = true;
  return m;
}

/** Translucent soft PBR for chimney / fire smoke puffs (vertex-coloured grey-blue). */
export function createSmokeMat(scene: Scene, name: string): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.White();
  m.roughness = 1.0;
  m.metallic = 0.0;
  m.environmentIntensity = 0.4;
  m.specularIntensity = 0.0;
  m.emissiveColor = new Color3(0.2, 0.22, 0.25);
  m.maxSimultaneousLights = 3;
  m.fogEnabled = true;
  m.backFaceCulling = false;
  m.twoSidedLighting = true;
  m.opacityTexture = null;
  m.alpha = 0.5;
  m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  m.disableDepthWrite = true;
  m.needDepthPrePass = false;
  return m;
}

/** Unlit PBR board: shows its texture at full brightness day/night. */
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

/** Draw into a canvas-backed DynamicTexture. */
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

/** Standard lit/emissive sign material. */
export function createSignMaterial(
  scene: Scene,
  name: string,
  texture: DynamicTexture,
  opts: { emissive?: number; twoSided?: boolean; selfLit?: boolean } = {},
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
    m.disableLighting = true;
    m.emissiveColor = new Color3(1, 1, 1);
  }
  return m;
}
