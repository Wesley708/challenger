// ————————————————————————————————————————————————————————————————————————————
// ALPINE SCENERY — canvas/DynamicTexture painters for the wooden boards
// ("PICO GLACIAL", "VILA DO CHALÉ →", "REFÚGIO PICO GLACIAL", ...) + plane helper
// ————————————————————————————————————————————————————————————————————————————
import { DynamicTexture, Mesh, MeshBuilder, Scene, TransformNode } from '@babylonjs/core';
import { createSignMaterial, makeCanvasTexture } from './materials';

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

function woodBackground(ctx: CanvasRenderingContext2D, w: number, h: number, planks = 3, cold = false): void {
  ctx.fillStyle = cold ? '#5c4632' : '#7a5a3a';
  ctx.fillRect(0, 0, w, h);
  const ph = h / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    ctx.fillStyle = i % 2 === 0 ? (cold ? '#66503a' : '#83603d') : (cold ? '#57422f' : '#735334');
    ctx.fillRect(0, y, w, ph);
    ctx.strokeStyle = 'rgba(48,30,16,0.45)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 4; k++) {
      const gy = y + 10 + ((k * 37 + i * 23) % Math.max(12, ph - 16));
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(w * 0.3, gy + 5, w * 0.6, gy - 5, w, gy + 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(34,20,10,0.85)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#3f2c1a';
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, w - 18, h - 18);
  // snow dust on the top edge of the board
  ctx.fillStyle = 'rgba(244,248,252,0.9)';
  ctx.beginPath();
  ctx.moveTo(14, 14);
  for (let x = 14; x <= w - 14; x += 26) {
    ctx.lineTo(x, 10 + ((x * 7) % 9));
    ctx.lineTo(x + 13, 16 + ((x * 5) % 7));
  }
  ctx.lineTo(w - 14, 16);
  ctx.lineTo(w - 14, 14);
  ctx.closePath();
  ctx.fill();
}

export function textureWoodSign(scene: Scene, name: string, text: string, sub?: string, cold = false): DynamicTexture {
  return makeCanvasTexture(scene, name, 512, 160, (ctx, w, h) => {
    woodBackground(ctx, w, h, 3, cold);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitFont(ctx, text, w - 70, 70, 'Georgia, "Times New Roman", serif');
    ctx.fillStyle = 'rgba(30,18,8,0.85)';
    ctx.fillText(text, w / 2 + 3, h / 2 + (sub ? -14 : 5));
    ctx.fillStyle = '#f6ead0';
    ctx.fillText(text, w / 2, h / 2 + (sub ? -16 : 2));
    if (sub) {
      fitFont(ctx, sub, w - 90, 30, 'Georgia, serif');
      ctx.fillStyle = '#f2c980';
      ctx.fillText(sub, w / 2, h - 34);
    }
  });
}

/** Big lit board above the refuge door: lettering in warm gold on dark timber. */
export function textureRefugeBoard(scene: Scene, name: string): DynamicTexture {
  return makeCanvasTexture(scene, name, 768, 192, (ctx, w, h) => {
    ctx.fillStyle = '#3c2b1c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8a623f';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = '#2a1c10';
    ctx.lineWidth = 3;
    ctx.strokeRect(20, 20, w - 40, h - 40);
    // snow crystal icon (left)
    ctx.save();
    ctx.translate(84, h / 2);
    ctx.strokeStyle = '#bfe3ff';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(-Math.cos(a) * 46, -Math.sin(a) * 46);
      ctx.lineTo(Math.cos(a) * 46, Math.sin(a) * 46);
      ctx.stroke();
      for (const sgn of [-1, 1]) {
        const bx = Math.cos(a) * 28 * sgn, by = Math.sin(a) * 28 * sgn;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx - Math.sin(a) * 13 + Math.cos(a) * 10 * sgn, by + Math.cos(a) * 13 + Math.sin(a) * 10 * sgn);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.sin(a) * 13 + Math.cos(a) * 10 * sgn, by - Math.cos(a) * 13 + Math.sin(a) * 10 * sgn);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#1d130b';
    fitFont(ctx, 'REFÚGIO PICO GLACIAL', w - 220, 62, 'Georgia, "Times New Roman", serif');
    ctx.fillText('REFÚGIO PICO GLACIAL', w / 2 + 34 + 3, 78 + 3);
    ctx.fillStyle = '#ffd88a';
    ctx.fillText('REFÚGIO PICO GLACIAL', w / 2 + 34, 78);
    fitFont(ctx, 'HOTEL · FONDUE · LAREIRA', w - 260, 26, 'Georgia, serif');
    ctx.fillStyle = '#e6c9a0';
    ctx.fillText('HOTEL · FONDUE · LAREIRA', w / 2 + 34, 140);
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
