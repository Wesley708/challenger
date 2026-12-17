import {
  Color3,
  Mesh,
  PBRMaterial,
  Scene,
  VertexData,
} from '@babylonjs/core';
import { groundHeightAt } from '../world/mapLayout';

/**
 * VictoryConfettiSystem — papel picado 3D leve para a comemoração de vitória.
 *
 * Um único mesh com thin instances (1 draw call). Todas as partículas são
 * simulações escalares em TypedArrays: nenhum objeto é alocado por frame.
 * Física: gravidade com velocidade terminal de papel (~2,4 m/s), arrasto
 * horizontal puxando para o vento global, oscilação lateral (flap) e
 * rotação 3D (yaw/pitch/roll). Ao tocar o chão a partícula deita e congela.
 *
 * Ciclo de vida: burst() liga as ~N partículas (padrão 700) por ~11 s
 * (os últimos 1,1 s encolhem até sumir); depois o mesh é ocultado e os
 * buffers ficam zerados até o próximo burst. reset() limpa imediatamente
 * (usado no "Correr novamente").
 */

const LIFETIME_SEC = 11.0;
const FADE_SEC = 1.1;
const GRAVITY = 3.4;
const TERMINAL_FALL = 2.45; // m/s (papel cai devagar)
const WIND_X = 1.55;
const WIND_Z = 0.75;

// Cores vivas (RGB linear-ish 0..1) — dourado, vermelho, branco, ciano, azul, laranja, roxo, verde, rosa
const PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [1.0, 0.82, 0.22],
  [1.0, 0.33, 0.36],
  [0.97, 0.97, 0.97],
  [0.3, 0.79, 0.94],
  [0.23, 0.52, 1.0],
  [1.0, 0.55, 0.24],
  [0.78, 0.49, 1.0],
  [0.54, 0.79, 0.15],
  [1.0, 0.28, 0.49],
  [1.0, 0.95, 0.6],
];

const CONF_W = 0.17;
const CONF_H = 0.26;

export interface VictoryConfettiStats {
  active: boolean;
  particles: number;
  landed: number;
  elapsed: number;
}

export class VictoryConfettiSystem {
  public readonly mesh: Mesh;
  private readonly material: PBRMaterial;
  private readonly count: number;

  private active = false;
  private elapsed = 0;
  private landedCount = 0;

  // SoA por partícula
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly gy: Float32Array;
  private readonly yaw: Float32Array;
  private readonly pitch: Float32Array;
  private readonly roll: Float32Array;
  private readonly wyaw: Float32Array;
  private readonly wpitch: Float32Array;
  private readonly wroll: Float32Array;
  private readonly phase: Float32Array;
  private readonly scale: Float32Array;
  private readonly landed: Uint8Array;

  private readonly matrices: Float32Array;
  private readonly colors: Float32Array;
  private rngState = 0x9e3779b9;

  constructor(scene: Scene, maxCount = 700) {
    this.count = Math.max(64, Math.min(1200, Math.floor(maxCount)));

    const n = this.count;
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.pz = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.gy = new Float32Array(n);
    this.yaw = new Float32Array(n);
    this.pitch = new Float32Array(n);
    this.roll = new Float32Array(n);
    this.wyaw = new Float32Array(n);
    this.wpitch = new Float32Array(n);
    this.wroll = new Float32Array(n);
    this.phase = new Float32Array(n);
    this.scale = new Float32Array(n);
    this.landed = new Uint8Array(n);
    this.matrices = new Float32Array(n * 16);
    this.colors = new Float32Array(n * 4);

    // Quad duplo lado (papel) — X/Y local, 2 triângulos
    const hw = CONF_W * 0.5;
    const hh = CONF_H * 0.5;
    const positions = [-hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0];
    const normals = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];
    const vertexColors = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    const indices = [0, 1, 2, 0, 2, 3];

    const mesh = new Mesh('victoryConfetti', scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.colors = vertexColors;
    vd.indices = indices;
    vd.applyToMesh(mesh, false);
    mesh.useVertexColors = true;
    mesh.hasVertexAlpha = false;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.doNotSyncBoundingInfo = true;

    // Material unlit: papel picado continua vivo de dia e à noite, sem luzes extras
    const material = new PBRMaterial('victoryConfettiMat', scene);
    material.unlit = true;
    material.albedoColor = Color3.White();
    material.backFaceCulling = false;
    material.metallic = 0;
    material.roughness = 1;
    mesh.material = material;

    mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    mesh.thinInstanceSetBuffer('color', this.colors, 4, false);
    // Matrizes zeradas (degeneradas) = invisíveis até o primeiro burst
    mesh.thinInstanceBufferUpdated('matrix');
    mesh.isVisible = false;

    this.mesh = mesh;
    this.material = material;
  }

  public get isActive(): boolean {
    return this.active;
  }

  public getDebugStats(): VictoryConfettiStats {
    return {
      active: this.active,
      particles: this.active ? this.count : 0,
      landed: this.landedCount,
      elapsed: this.elapsed,
    };
  }

  private nextRand(): number {
    // LCG rápido e determinístico por burst
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  /**
   * Dispara uma chuva de papel picado sobre a reta, à frente do carro.
   * `dirX/dirZ` = direção para onde o carro está virado (yaw 0 = +Z); a nuvem
   * se estende ~54 m à frente, ~24 m de largura, altitude 9..32 m.
   */
  public burst(anchorX: number, anchorY: number, anchorZ: number, dirX = 0, dirZ = 1): void {
    const n = this.count;
    this.rngState = ((Date.now() ^ (anchorX * 73856093) ^ (anchorZ * 19349663)) >>> 0) || 1;
    // Aquece o LCG para descorrelacionar bursts consecutivos
    for (let i = 0; i < 4; i++) this.nextRand();

    const dLen = Math.hypot(dirX, dirZ) || 1;
    const fx = dirX / dLen;
    const fz = dirZ / dLen;
    const rx = -fz;
    const rz = fx;

    const baseY = Math.max(anchorY, groundHeightAt(anchorX, anchorZ));
    for (let i = 0; i < n; i++) {
      const rAlong = this.nextRand();
      const rLat = this.nextRand();
      const rh = this.nextRand();
      const rv = this.nextRand();
      const along = -4 + rAlong * 58;
      const latHalf = along > 2 ? 13 : 9;
      const lateral = (rLat * 2 - 1) * latHalf;
      const px = anchorX + fx * along + rx * lateral;
      const pz = anchorZ + fz * along + rz * lateral;
      const gy = groundHeightAt(px, pz);
      this.px[i] = px;
      this.pz[i] = pz;
      this.gy[i] = gy;
      // Distribui a altura: mais partículas perto do topo → chuva contínua
      this.py[i] = Math.max(gy + 3, baseY) + 9 + Math.pow(rh, 0.75) * 23;
      this.vx[i] = (this.nextRand() - 0.5) * 3.2;
      this.vz[i] = (this.nextRand() - 0.5) * 3.2;
      this.vy[i] = -(0.8 + rv * 1.8);
      this.yaw[i] = this.nextRand() * Math.PI * 2;
      this.pitch[i] = this.nextRand() * Math.PI * 2;
      this.roll[i] = this.nextRand() * Math.PI * 2;
      this.wyaw[i] = (this.nextRand() - 0.5) * 3.4;
      this.wpitch[i] = (2.2 + this.nextRand() * 5.5) * (this.nextRand() < 0.5 ? -1 : 1);
      this.wroll[i] = (this.nextRand() - 0.5) * 2.6;
      this.phase[i] = this.nextRand() * Math.PI * 2;
      this.scale[i] = 0.72 + this.nextRand() * 0.62;
      this.landed[i] = 0;

      const col = PALETTE[Math.floor(this.nextRand() * PALETTE.length) % PALETTE.length];
      const o4 = i * 4;
      this.colors[o4] = col[0];
      this.colors[o4 + 1] = col[1];
      this.colors[o4 + 2] = col[2];
      this.colors[o4 + 3] = 1;
    }

    this.elapsed = 0;
    this.landedCount = 0;
    this.active = true;
    this.mesh.isVisible = true;
    // Escreve as matrizes iniciais imediatamente (sem piscar um frame na origem)
    this.writeFrame(0);
    this.mesh.thinInstanceSetBuffer('color', this.colors, 4, false);
    this.mesh.thinInstanceBufferUpdated('color');
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.thinInstanceRefreshBoundingInfo(true);
  }

  public reset(): void {
    if (!this.active && this.elapsed === 0) {
      this.mesh.isVisible = false;
      return;
    }
    this.active = false;
    this.elapsed = 0;
    this.landedCount = 0;
    this.matrices.fill(0);
    this.mesh.thinInstanceBufferUpdated('matrix');
    this.mesh.isVisible = false;
  }

  public update(dt: number): void {
    if (!this.active) return;
    const step = Math.max(0, Math.min(dt, 0.05));
    if (step <= 0) return;
    this.elapsed += step;
    if (this.elapsed >= LIFETIME_SEC) {
      this.reset();
      return;
    }

    const n = this.count;
    const horizontalEase = Math.min(1, step * 1.25);
    for (let i = 0; i < n; i++) {
      if (this.landed[i]) continue;
      const pxi = this.px[i];
      const pyi = this.py[i];
      const pzi = this.pz[i];
      // Arrasto: velocidade horizontal converge para o vento
      const nvx = this.vx[i] + (WIND_X - this.vx[i]) * horizontalEase;
      const nvz = this.vz[i] + (WIND_Z - this.vz[i]) * horizontalEase;
      // Queda com velocidade terminal de papel
      let nvy = this.vy[i] - GRAVITY * step;
      if (nvy < -TERMINAL_FALL) nvy = -TERMINAL_FALL;
      const nx = pxi + nvx * step;
      const ny = pyi + nvy * step;
      const nz = pzi + nvz * step;
      this.vx[i] = nvx;
      this.vz[i] = nvz;
      this.vy[i] = nvy;
      this.px[i] = nx;
      this.pz[i] = nz;

      if (ny <= this.gy[i] + 0.03) {
        this.py[i] = this.gy[i] + 0.03;
        this.landed[i] = 1;
        this.landedCount++;
        this.vx[i] = 0;
        this.vy[i] = 0;
        this.vz[i] = 0;
        // Deita no chão (quad local XY → plano XZ)
        this.pitch[i] = Math.PI * 0.5;
        this.roll[i] = 0;
      } else {
        this.py[i] = ny;
        this.yaw[i] += this.wyaw[i] * step;
        this.pitch[i] += this.wpitch[i] * step;
        this.roll[i] += this.wroll[i] * step;
      }
    }

    this.writeFrame(step);
    this.mesh.thinInstanceBufferUpdated('matrix');
  }

  private writeFrame(time: number): void {
    const n = this.count;
    const buf = this.matrices;
    const remaining = LIFETIME_SEC - this.elapsed;
    const fade = remaining < FADE_SEC ? Math.max(0, remaining / FADE_SEC) : 1;
    const t = this.elapsed;

    for (let i = 0; i < n; i++) {
      const o = i * 16;
      const sc = this.scale[i] * fade;
      const sinY = Math.sin(this.yaw[i]);
      const cosY = Math.cos(this.yaw[i]);
      const sinP = Math.sin(this.pitch[i]);
      const cosP = Math.cos(this.pitch[i]);
      const sinR = Math.sin(this.roll[i]);
      const cosR = Math.cos(this.roll[i]);

      // R = Rz(roll) * Rx(pitch) * Ry(yaw) em convenção row-vector (matrizes do Babylon)
      buf[o] = (cosR * cosY + sinR * sinP * sinY) * sc;
      buf[o + 1] = sinR * cosP * sc;
      buf[o + 2] = (-cosR * sinY + sinR * sinP * cosY) * sc;
      buf[o + 3] = 0;
      buf[o + 4] = (-sinR * cosY + cosR * sinP * sinY) * sc;
      buf[o + 5] = cosR * cosP * sc;
      buf[o + 6] = (sinR * sinY + cosR * sinP * cosY) * sc;
      buf[o + 7] = 0;
      buf[o + 8] = cosP * sinY * sc;
      buf[o + 9] = -sinP * sc;
      buf[o + 10] = cosP * cosY * sc;
      buf[o + 11] = 0;

      // Flap lateral (só no desenho, não altera a física)
      const landed = this.landed[i] !== 0;
      const flapX = landed ? 0 : Math.sin(t * 2.6 + this.phase[i]) * 0.34;
      const flapZ = landed ? 0 : Math.cos(t * 2.1 + this.phase[i] * 1.37) * 0.26;
      buf[o + 12] = this.px[i] + flapX;
      buf[o + 13] = this.py[i];
      buf[o + 14] = this.pz[i] + flapZ;
      buf[o + 15] = 1;
    }
  }

  public dispose(): void {
    this.mesh.dispose(false, false);
    this.material.dispose();
  }
}
