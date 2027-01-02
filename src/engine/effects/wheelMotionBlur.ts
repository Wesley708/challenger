import {
  DynamicTexture,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import type { CarMechanicsController } from '../vehicles/carController';
import type { CarInputState, CarModelId } from '../vehicles/vehicleSpecs';

interface WheelMotionBlurDisc {
  mesh: Mesh;
  isFront: boolean;
  sideSign: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

const RIM_RATIO_BY_ID: Record<CarModelId, number> = {
  muscle: 0.785,
  hatch: 0.755,
  buggy: 0.525,
  flat6: 0.732,
  rally: 0.73,
  phoenix: 0.735,
  asti: 0.72,
  jdm: 0.74,
  stinger: 0.745,
  lasley: 0.72,
  hotrod: 0.74,
  hotrod33: 0.76,
  thunderbolt: 0.735,
  sialia: 0.73,
  sanremo: 0.735,
  goblin: 0.775,
  goblin_ps2: 0.775,
  palomino: 0.73,
  palomino_ps2: 0.73,
  duntov: 0.73,
  milano: 0.73,
  kiri: 0.73,
  libeccio: 0.74,
  exterminator: 0.75,
  lightbody: 0.7,
  bokaroo: 0.7,
  shvantraveller: 0.7,
  eugene: 0.68,
  shvancustom: 0.73,
  conquer: 0.72,
  fairheavensw80: 0.73,
  fairheavensw84: 0.73,
  fairheavenlt: 0.73,
  shvan92: 0.71,
  doutrive: 0.72,
  apx: 0.73,
  negotiator: 0.72,
  trinity: 0.74,
  carter: 0.73,
  canyon: 0.73,
};

export class WheelMotionBlurSystem {
  private readonly scene: Scene;
  private discs: WheelMotionBlurDisc[] = [];
  private tex: DynamicTexture | null = null;
  private frontMat: StandardMaterial | null = null;
  private rearMat: StandardMaterial | null = null;
  private spinFrontRad = 0;
  private spinRearRad = 0;
  private warmupFrames = 2;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  private ensureResources(): void {
    if (!this.tex) {
      const size = 256;
      const tex = new DynamicTexture(
        'wheelMotionBlurTex',
        { width: size, height: size },
        this.scene,
        true,
      );
      tex.hasAlpha = true;
      const ctx = tex.getContext();
      const cx = size * 0.5;
      const cy = size * 0.5;
      const outerR = size * 0.485;
      ctx.clearRect(0, 0, size, size);
      const img = ctx.getImageData(0, 0, size, size);
      const data = img.data;
      const smoothstep = (e0: number, e1: number, v: number) => {
        const t = clamp((v - e0) / (e1 - e0), 0, 1);
        return t * t * (3 - 2 * t);
      };

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const rNorm = Math.hypot(dx, dy) / outerR;
          const idx = (y * size + x) * 4;
          if (rNorm <= 0.17 || rNorm >= 1.0) {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
            continue;
          }

          const radFade = smoothstep(0.17, 0.28, rNorm) * (1 - smoothstep(0.82, 0.99, rNorm));
          const theta = Math.atan2(dy, dx);
          const wave5 = 0.5 + 0.5 * Math.cos(theta * 5.0 + rNorm * 0.35);
          const wave10 = 0.5 + 0.5 * Math.cos(theta * 10.0 - rNorm * 0.25);
          const microStreak = 0.5 + 0.5 * Math.sin(theta * 24.0 + rNorm * 0.5);
          const lum = Math.round(
            52 + wave5 * 74 + wave10 * 32 + microStreak * 12 + (rNorm > 0.78 ? 22 : 0),
          );
          const alpha = Math.round(255 * radFade * (0.46 + 0.36 * wave5 + 0.18 * wave10));
          data[idx] = clamp(lum - 4, 0, 255);
          data[idx + 1] = clamp(lum, 0, 255);
          data[idx + 2] = clamp(lum + 6, 0, 255);
          data[idx + 3] = clamp(alpha, 0, 255);
        }
      }
      ctx.putImageData(img, 0, 0);
      tex.update(false);
      this.tex = tex;
    }

    const createBlurMat = (name: string): StandardMaterial => {
      const mat = new StandardMaterial(name, this.scene);
      mat.diffuseTexture = this.tex;
      mat.useAlphaFromDiffuseTexture = true;
      mat.diffuseColor.set(1, 1, 1);
      mat.specularColor.set(0.24, 0.26, 0.3);
      mat.specularPower = 48;
      mat.emissiveColor.set(0.06, 0.07, 0.09);
      mat.alpha = 0;
      mat.disableDepthWrite = true;
      mat.backFaceCulling = false;
      mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
      return mat;
    };

    if (!this.frontMat) {
      this.frontMat = createBlurMat('wheelMotionBlurFrontMat');
    }
    if (!this.rearMat) {
      this.rearMat = createBlurMat('wheelMotionBlurRearMat');
    }
  }

  public attach(
    ctrl: CarMechanicsController,
    prefix: string,
  ): void {
    this.ensureResources();
    this.clearDiscs();

    const wheelSpecs: Array<{
      node: TransformNode | null;
      tag: string;
      isFront: boolean;
      isLeft: boolean;
    }> = [
      { node: ctrl.rig.wheelFL, tag: 'FL', isFront: true, isLeft: true },
      { node: ctrl.rig.wheelFR, tag: 'FR', isFront: true, isLeft: false },
      { node: ctrl.rig.wheelRL, tag: 'RL', isFront: false, isLeft: true },
      { node: ctrl.rig.wheelRR, tag: 'RR', isFront: false, isLeft: false },
    ];

    for (const w of wheelSpecs) {
      if (!w.node) continue;
      w.node.computeWorldMatrix(true);
      const invWheel = Matrix.Invert(w.node.getWorldMatrix());
      const childMeshes = w.node.getChildMeshes(false);
      let minX = Infinity;
      let maxX = -Infinity;
      for (const m of childMeshes) {
        if (!m.isVisible || m.getTotalVertices() === 0) continue;
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        for (const v of bb.vectorsWorld) {
          const localV = Vector3.TransformCoordinates(v, invWheel);
          if (localV.x < minX) minX = localV.x;
          if (localV.x > maxX) maxX = localV.x;
        }
      }

      const sign = w.isLeft ? 1 : -1;
      const cx = Number.isFinite(minX) && Number.isFinite(maxX) ? (minX + maxX) * 0.5 : 0;
      const hw =
        Number.isFinite(minX) && Number.isFinite(maxX) && maxX > minX
          ? (maxX - minX) * 0.5
          : w.isFront
            ? ctrl.spec.frontHalfTireW
            : ctrl.spec.rearHalfTireW;
      const wheelRadius = w.isFront ? ctrl.spec.frontRadius : ctrl.spec.rearRadius;
      const rimRatio = RIM_RATIO_BY_ID[ctrl.spec.id];
      const rimRadius = wheelRadius * rimRatio;
      const discX = cx + sign * hw * 0.5;

      const disc = MeshBuilder.CreateDisc(
        `${prefix}Wheel_${w.tag}_MotionBlur`,
        {
          radius: rimRadius,
          tessellation: 32,
          sideOrientation: Mesh.DOUBLESIDE,
        },
        this.scene,
      );
      disc.parent = w.node;
      disc.position.set(discX, 0, 0);
      disc.rotation.set(0, Math.PI * 0.5, 0);
      disc.material = w.isFront ? this.frontMat : this.rearMat;
      disc.isPickable = false;
      disc.receiveShadows = false;
      disc.isVisible = false;

      this.discs.push({ mesh: disc, isFront: w.isFront, sideSign: sign });
    }
  }

  public update(dt: number, ctrl: CarMechanicsController | null, _input: CarInputState): void {
    if (!ctrl || this.discs.length === 0) return;
    if (this.warmupFrames > 0) {
      // Draw the blur discs at zero alpha for a couple of frames right after mounting so the
      // material compiles during loading instead of hitching at ~56 km/h.
      this.warmupFrames -= 1;
      for (let i = 0; i < this.discs.length; i++) this.discs[i].mesh.isVisible = true;
      return;
    }

    const frontRadius = Math.max(0.15, ctrl.spec.frontRadius);
    const rearRadius = Math.max(0.15, ctrl.spec.rearRadius);
    // Use the physics-driven visual wheel angular velocity (already includes handbrake/brake
    // lock, ABS stutter and launch wheelspin) so blur matches what the tires are actually doing.
    const frontOmegaSigned = ctrl.wheelVisualOmega[0];
    const rearOmegaSigned = ctrl.wheelVisualOmega[2];
    const frontOmega = Math.abs(frontOmegaSigned);
    const rearOmega = Math.abs(rearOmegaSigned);

    this.spinFrontRad = (this.spinFrontRad + frontOmegaSigned * dt) % (Math.PI * 2);
    this.spinRearRad = (this.spinRearRad + rearOmegaSigned * dt) % (Math.PI * 2);

    const carSpeedKmh = Math.abs(ctrl.speed) * 3.6;
    const frontWheelKmh = frontOmega * frontRadius * 3.6;
    const rearWheelKmh = rearOmega * rearRadius * 3.6;
    const frontVisible = carSpeedKmh > 56 && frontWheelKmh > 56;
    const rearVisible = carSpeedKmh > 56 && rearWheelKmh > 56;

    if (this.frontMat) {
      const frontIntensity = frontVisible ? clamp((frontWheelKmh - 56) / 85, 0.05, 1) : 0;
      this.frontMat.alpha = 0.66 * frontIntensity;
    }
    if (this.rearMat) {
      const rearIntensity = rearVisible ? clamp((rearWheelKmh - 56) / 85, 0.05, 1) : 0;
      this.rearMat.alpha = 0.66 * rearIntensity;
    }

    for (let i = 0; i < this.discs.length; i++) {
      const entry = this.discs[i];
      const visible = entry.isFront ? frontVisible : rearVisible;
      entry.mesh.isVisible = visible;
      if (visible) {
        const spinPhase = entry.isFront ? this.spinFrontRad : this.spinRearRad;
        entry.mesh.rotation.z = entry.sideSign * spinPhase * 0.48;
      }
    }
  }

  public clearDiscs(): void {
    for (const entry of this.discs) {
      entry.mesh.dispose();
    }
    this.discs.length = 0;
    this.spinFrontRad = 0;
    this.spinRearRad = 0;
    this.warmupFrames = 2;
  }

  public dispose(): void {
    this.clearDiscs();
    this.frontMat?.dispose();
    this.frontMat = null;
    this.rearMat?.dispose();
    this.rearMat = null;
    this.tex?.dispose();
    this.tex = null;
  }
}
