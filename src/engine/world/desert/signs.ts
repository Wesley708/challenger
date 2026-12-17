// ————————————————————————————————————————————————————————————————————————————
// DESERT SCENERY — small DynamicTexture sign painters + plane helper
// (everything procedural; no files added to public/assets)
// ————————————————————————————————————————————————————————————————————————————
import { DynamicTexture, Mesh, MeshBuilder, Scene, TransformNode } from '@babylonjs/core';
import { makeCanvasTexture, createSignMaterial, createUnlitSignMaterial } from './materials';

function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  maxSize: number,
  family: string,
  weight = 'bold',
): number {
  let size = maxSize;
  for (;;) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxW || size <= 12) return size;
    size -= 2;
  }
}

function woodBackground(ctx: CanvasRenderingContext2D, w: number, h: number, planks = 4): void {
  ctx.fillStyle = '#7a5a3a';
  ctx.fillRect(0, 0, w, h);
  const ph = h / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    ctx.fillStyle = i % 2 === 0 ? '#83603d' : '#735334';
    ctx.fillRect(0, y, w, ph);
    // plank grain lines
    ctx.strokeStyle = 'rgba(58,38,20,0.45)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 4; k++) {
      const gy = y + 10 + ((k * 37 + i * 23) % Math.max(12, ph - 16));
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(w * 0.3, gy + 5, w * 0.6, gy - 5, w, gy + 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(40,24,12,0.85)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  // border frame
  ctx.strokeStyle = '#4b3520';
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, w - 18, h - 18);
}

export function textureRusticSign(scene: Scene, name: string, text: string, sub?: string): DynamicTexture {
  return makeCanvasTexture(scene, name, 512, 160, (ctx, w, h) => {
    woodBackground(ctx, w, h, 3);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitFont(ctx, text, w - 70, 70, 'Georgia, "Times New Roman", serif');
    ctx.fillStyle = 'rgba(35,20,10,0.8)';
    ctx.fillText(text, w / 2 + 3, h / 2 + (sub ? -14 : 5));
    ctx.fillStyle = '#f3e2c0';
    ctx.fillText(text, w / 2, h / 2 + (sub ? -16 : 2));
    if (sub) {
      fitFont(ctx, sub, w - 90, 28, 'Georgia, serif');
      ctx.fillStyle = '#e7c48f';
      ctx.fillText(sub, w / 2, h - 30);
    }
  });
}

export function textureHighwaySign(scene: Scene, name: string, line1: string, line2: string): DynamicTexture {
  return makeCanvasTexture(scene, name, 768, 256, (ctx, w, h) => {
    ctx.fillStyle = '#e7e2d2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1f4a35';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#1f4a35';
    ctx.fillRect(22, 22, w - 44, h - 44);
    ctx.strokeStyle = '#f1ecdc';
    ctx.lineWidth = 6;
    ctx.strokeRect(36, 36, w - 72, h - 72);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f4f0e2';
    fitFont(ctx, line1, w - 110, 84, 'Arial, Helvetica, sans-serif');
    ctx.fillText(line1, w / 2, h * 0.36);
    fitFont(ctx, line2, w - 110, 66, 'Arial, Helvetica, sans-serif');
    ctx.fillStyle = '#ffcf7a';
    ctx.fillText(line2, w / 2, h * 0.72);
  });
}

/** Retro warm neon on a dark board (painted with glow passes). */
export function textureNeonSign(
  scene: Scene,
  name: string,
  lines: Array<{ text: string; color: string; size: number }>,
): DynamicTexture {
  return makeCanvasTexture(scene, name, 768, 384, (ctx, w, h) => {
    ctx.fillStyle = '#231d1c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#5a4034';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let total = 0;
    for (const l of lines) total += l.size;
    let y = (h - total) / 2;
    for (const l of lines) {
      const cy = y + l.size * 0.52;
      fitFont(ctx, l.text, w - 70, l.size, '"Arial Black", Impact, Arial, sans-serif', '900');
      // glow passes
      ctx.shadowColor = l.color;
      ctx.shadowBlur = 34;
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, w / 2, cy);
      ctx.shadowBlur = 16;
      ctx.fillText(l.text, w / 2, cy);
      ctx.shadowBlur = 0;
      // hot core
      ctx.fillStyle = '#fff3d6';
      ctx.fillText(l.text, w / 2, cy);
      y += l.size;
    }
    // underline tube
    ctx.shadowColor = '#ff6b3d';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#ff8a4c';
    ctx.fillRect(90, h - 70, w - 180, 10);
    ctx.shadowBlur = 0;
  });
}

/** Mid-century geometric poster for the roadside billboard. */
export function textureBillboard(scene: Scene, name: string): DynamicTexture {
  return makeCanvasTexture(scene, name, 768, 384, (ctx, w, h) => {
    // sunset sky bands
    const bands = ['#f6c37a', '#f3a15c', '#e87a4a', '#c8553a'];
    for (let i = 0; i < bands.length; i++) {
      ctx.fillStyle = bands[i];
      ctx.fillRect(0, (i * h) / 4 * 0.72, w, (h / 4) * 0.72 + 1);
    }
    ctx.fillStyle = '#d9924a';
    ctx.fillRect(0, h * 0.54, w, h * 0.46);
    // sun disc
    ctx.fillStyle = '#ffe2a0';
    ctx.beginPath();
    ctx.arc(w * 0.72, h * 0.5, 62, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(w * 0.72, h * 0.5, 44, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb347';
    ctx.fill();
    // mesa silhouettes
    ctx.fillStyle = '#8f3b26';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.8);
    ctx.lineTo(0, h * 0.58);
    ctx.lineTo(w * 0.13, h * 0.52);
    ctx.lineTo(w * 0.3, h * 0.52);
    ctx.lineTo(w * 0.36, h * 0.6);
    ctx.lineTo(w * 0.44, h * 0.6);
    ctx.lineTo(w * 0.5, h * 0.7);
    ctx.lineTo(w * 0.6, h * 0.7);
    ctx.lineTo(w * 0.66, h * 0.62);
    ctx.lineTo(w * 0.86, h * 0.62);
    ctx.lineTo(w * 0.94, h * 0.7);
    ctx.lineTo(w, h * 0.7);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();
    // road stripe
    ctx.fillStyle = '#2b2b2e';
    ctx.beginPath();
    ctx.moveTo(w * 0.42, h);
    ctx.lineTo(w * 0.5, h * 0.78);
    ctx.lineTo(w * 0.54, h * 0.78);
    ctx.lineTo(w * 0.62, h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.moveTo(w * 0.514, h);
    ctx.lineTo(w * 0.518, h * 0.8);
    ctx.lineTo(w * 0.526, h * 0.8);
    ctx.lineTo(w * 0.53, h);
    ctx.closePath();
    ctx.fill();
    // lettering plate
    ctx.fillStyle = 'rgba(38,22,16,0.86)';
    ctx.fillRect(28, 26, w * 0.52, 116);
    ctx.strokeStyle = '#ffb347';
    ctx.lineWidth = 5;
    ctx.strokeRect(28, 26, w * 0.52, 116);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffdda0';
    ctx.font = '900 58px "Arial Black", Impact, Arial, sans-serif';
    ctx.fillText('CÂNION', 48, 66);
    ctx.fillStyle = '#ff8a4c';
    ctx.fillText('VERMELHO', 48, 118);
    // saguaro silhouette (left)
    ctx.fillStyle = '#2f4a2c';
    const sx = 92, sy = h * 0.86;
    ctx.fillRect(sx - 8, sy - 120, 16, 120);
    ctx.fillRect(sx - 34, sy - 96, 14, 42);
    ctx.fillRect(sx - 34, sy - 60, 28, 12);
    ctx.fillRect(sx + 22, sy - 110, 14, 40);
    ctx.fillRect(sx + 8, sy - 78, 28, 12);
  });
}

export function createSignPlane(
  scene: Scene,
  parent: TransformNode,
  name: string,
  width: number,
  height: number,
  texture: DynamicTexture,
  opts: { emissive?: number; x?: number; y?: number; z?: number; yaw?: number; twoSided?: boolean; selfLit?: boolean } = {},
): { mesh: Mesh; material: ReturnType<typeof createSignMaterial> } {
  const material = createSignMaterial(scene, `${name}Mat`, texture, {
    emissive: opts.emissive ?? 0.85,
    twoSided: opts.twoSided ?? true,
    selfLit: opts.selfLit ?? false,
  });
  const mesh = MeshBuilder.CreatePlane(name, { width, height }, scene);
  mesh.material = material;
  mesh.parent = parent;
  mesh.position.set(opts.x ?? 0, opts.y ?? 0, opts.z ?? 0);
  mesh.rotation.y = opts.yaw ?? 0;
  mesh.isPickable = false;
  return { mesh, material };
}

/** Self-lit board (neon): unlit PBR so the canvas texture glows at day and night. */
export function createUnlitSignPlane(
  scene: Scene,
  parent: TransformNode,
  name: string,
  width: number,
  height: number,
  texture: DynamicTexture,
  opts: { x?: number; y?: number; z?: number; yaw?: number } = {},
): { mesh: Mesh; material: import('@babylonjs/core').PBRMaterial } {
  const material = createUnlitSignMaterial(scene, `${name}Mat`, texture);
  const mesh = MeshBuilder.CreatePlane(name, { width, height }, scene);
  mesh.material = material;
  mesh.parent = parent;
  mesh.position.set(opts.x ?? 0, opts.y ?? 0, opts.z ?? 0);
  mesh.rotation.y = opts.yaw ?? 0;
  mesh.isPickable = false;
  return { mesh, material };
}
