import {
  AssetContainer,
  Color3,
  Material,
  MaterialDefines,
  MaterialPluginBase,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  ShaderLanguage,
  ShadowGenerator,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
  type GlowLayer,
  type Nullable,
} from '@babylonjs/core';
import type { CarModelId, ChallengerMechanicsController } from './carMechanics';
import { criarSombraContato } from './worldMap';

const FOX_EYE_L: readonly [number, number, number] = [-0.151, 0.188, -0.293];
const FOX_EYE_R: readonly [number, number, number] = [-0.263, 0.191, -0.262];
const FOX_NOSE: readonly [number, number, number] = [-0.247, 0.084, -0.319];
const FOX_NOSE_BRIDGE: readonly [number, number, number] = [-0.238, 0.106, -0.318];

/**
 * Custom GLSL PBR plugin adding anisotropic 3D fur-strand micro-relief,
 * underside fur AO, sunset rim warmth, and glossy eye/nose specular behavior.
 */
class FoxFurShaderPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'FoxFurShader', 210, { FOX_FUR_SHADER: false }, true, true);
    this._bindsMaterialValuesOnly = true;
    this._enable(true);
  }

  public override getClassName(): string {
    return 'FoxFurShaderPlugin';
  }

  public override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL;
  }

  public override prepareDefines(defines: MaterialDefines): void {
    (defines as MaterialDefines & { FOX_FUR_SHADER: boolean }).FOX_FUR_SHADER = true;
  }

  public override getCustomCode(
    shaderType: string,
    shaderLanguage = ShaderLanguage.GLSL,
  ): Nullable<{ [pointName: string]: string }> {
    if (shaderLanguage !== ShaderLanguage.GLSL) {
      return null;
    }

    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
          #ifdef FOX_FUR_SHADER
            varying vec3 vFoxLocalPos;
            varying vec3 vFoxLocalNormal;
            varying vec3 vFoxWorldX;
            varying vec3 vFoxWorldY;
            varying vec3 vFoxWorldZ;
          #endif
        `,
        CUSTOM_VERTEX_MAIN_END: `
          #ifdef FOX_FUR_SHADER
            vFoxLocalPos = position;
            #ifdef NORMAL
              vFoxLocalNormal = normal;
            #else
              vFoxLocalNormal = vec3(0.0, 1.0, 0.0);
            #endif
            vFoxWorldX = normalize((finalWorld * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
            vFoxWorldY = normalize((finalWorld * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
            vFoxWorldZ = normalize((finalWorld * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
          #endif
        `,
      };
    }

    if (shaderType !== 'fragment') {
      return null;
    }

    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        #ifdef FOX_FUR_SHADER
          varying vec3 vFoxLocalPos;
          varying vec3 vFoxLocalNormal;
          varying vec3 vFoxWorldX;
          varying vec3 vFoxWorldY;
          varying vec3 vFoxWorldZ;

          float foxHash31(vec3 p) {
            p = mod(p, 289.0);
            p = fract(p * vec3(443.8975, 397.2973, 491.1871));
            p += dot(p, p.yxz + 19.19);
            return fract((p.x + p.y) * p.z);
          }

          float foxNoise3(vec3 p) {
            vec3 i = floor(p);
            vec3 f = fract(p);
            vec3 u = f * f * (3.0 - 2.0 * f);
            float n000 = foxHash31(i + vec3(0.0, 0.0, 0.0));
            float n100 = foxHash31(i + vec3(1.0, 0.0, 0.0));
            float n010 = foxHash31(i + vec3(0.0, 1.0, 0.0));
            float n110 = foxHash31(i + vec3(1.0, 1.0, 0.0));
            float n001 = foxHash31(i + vec3(0.0, 0.0, 1.0));
            float n101 = foxHash31(i + vec3(1.0, 0.0, 1.0));
            float n011 = foxHash31(i + vec3(0.0, 1.0, 1.0));
            float n111 = foxHash31(i + vec3(1.0, 1.0, 1.0));
            float nx00 = mix(n000, n100, u.x);
            float nx10 = mix(n010, n110, u.x);
            float nx01 = mix(n001, n101, u.x);
            float nx11 = mix(n011, n111, u.x);
            return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
          }

          float foxFurField(vec3 lp) {
            // Elongated directional fur wisps + fine guard-hair layer
            vec3 q = vec3(lp.x * 64.0, lp.y * 23.0, lp.z * 64.0);
            float coarse = foxNoise3(q * 0.45);
            float mid = foxNoise3(q * 1.15 + vec3(4.1, 9.7, 3.2));
            float fine = foxNoise3(q * 2.40 + vec3(11.3, 17.1, 8.9));
            return coarse * 0.46 + mid * 0.34 + fine * 0.20;
          }

          vec3 foxFurGrad(vec3 lp) {
            float eps = 0.0036;
            float h0 = foxFurField(lp);
            float hx = foxFurField(lp + vec3(eps, 0.0, 0.0));
            float hy = foxFurField(lp + vec3(0.0, eps, 0.0));
            float hz = foxFurField(lp + vec3(0.0, 0.0, eps));
            return vec3(h0 - hx, h0 - hy, h0 - hz) / eps;
          }

          float foxFeatureMasks(vec3 lp, out float outEyeMask, out float outNoseMask) {
            float dEyeL = length(lp - vec3(-0.151, 0.188, -0.293));
            float dEyeR = length(lp - vec3(-0.263, 0.191, -0.262));
            float dEye = min(dEyeL, dEyeR);
            float dNose = length((lp - vec3(-0.247, 0.084, -0.319)) * vec3(1.0, 1.25, 1.0));
            outEyeMask = 1.0 - smoothstep(0.012, 0.022, dEye);
            outNoseMask = 1.0 - smoothstep(0.012, 0.023, dNose);
            return clamp(max(outEyeMask, outNoseMask), 0.0, 1.0);
          }
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
        #ifdef FOX_FUR_SHADER
          // Guarantee completely solid, opaque coat regardless of vertex/material alpha state
          alpha = 1.0;

          float foxEyeMask = 0.0;
          float foxNoseMask = 0.0;
          float foxGlossMask = foxFeatureMasks(vFoxLocalPos, foxEyeMask, foxNoseMask);

          float foxStrands = foxFurField(vFoxLocalPos);
          float foxMacroTuft = foxNoise3(vFoxLocalPos * 13.5);
          vec3 foxNrmL = normalize(vFoxLocalNormal);

          // Soft underside fur AO so neck ruff, cheeks, chest, and legs separate cleanly
          float foxUpFactor = smoothstep(-0.80, 0.55, foxNrmL.y);
          float foxFurAO = mix(0.68, 1.08, foxUpFactor);

          // Fur tuft micro-contrast + golden guard-hair tips
          float furShift = mix(0.84, 1.18, foxStrands) * mix(0.92, 1.09, foxMacroTuft);
          vec3 foxCoat = surfaceAlbedo * furShift * foxFurAO;

          // Rich warm red-fox russet boost on fur; keep chest/cheeks/tail-tip warm golden-ivory
          float furSat = max(foxCoat.r, max(foxCoat.g, foxCoat.b)) - min(foxCoat.r, min(foxCoat.g, foxCoat.b));
          foxCoat = mix(
            foxCoat * vec3(1.04, 0.99, 0.91),
            foxCoat * vec3(1.16, 0.92, 0.66),
            smoothstep(0.035, 0.20, furSat)
          );

          // Soft warm sunset rim halo across fluffy coat silhouette
          float foxRim = pow(1.0 - clamp(abs(dot(normalize(normalW), viewDirectionW)), 0.0, 1.0), 2.8);
          foxCoat += foxCoat * vec3(0.42, 0.24, 0.09) * foxRim * (1.0 - foxGlossMask);

          // Dark eye-liner sockets & snout base behind the 3D glossy eye/nose meshes
          vec3 foxSocketCol = vec3(0.012, 0.008, 0.008);
          surfaceAlbedo = mix(foxCoat, foxSocketCol, foxGlossMask * 0.95);
        #endif
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        #ifdef FOX_FUR_SHADER
          vec3 foxGrad = foxFurGrad(vFoxLocalPos);
          vec3 foxGradW = vFoxWorldX * foxGrad.x + vFoxWorldY * foxGrad.y + vFoxWorldZ * foxGrad.z;
          float foxBumpAmp = mix(0.012, 0.0005, foxGlossMask);
          normalW = normalize(normalW + foxGradW * foxBumpAmp);
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
        #ifdef FOX_FUR_SHADER
          float foxMR_eye = 0.0;
          float foxMR_nose = 0.0;
          float foxMR_gloss = foxFeatureMasks(vFoxLocalPos, foxMR_eye, foxMR_nose);
          float foxMR_fur = foxFurField(vFoxLocalPos);
          float furRough = clamp(0.80 + (0.5 - foxMR_fur) * 0.16, 0.64, 0.92);
          metallicRoughness.g = mix(furRough, 0.14, foxMR_gloss);
        #endif
      `,
    };
  }
}

export interface FoxShowcaseResult {
  root: TransformNode;
  roofShadow: Mesh;
  footOffsetY: number;
  height: number;
  baseAnchorY: number;
  baseAnchorZ: number;
  baseScale: number;
  baseQuat: Quaternion;
  leanQuat: Quaternion;
  currentSteerLean: number;
  currentPitchLean: number;
}

const CAR_ROOF_ANCHORS: Record<CarModelId, { roofY: number; roofZ: number }> = {
  challenger: { roofY: 1.255, roofZ: -0.35 },
  i30: { roofY: 1.402, roofZ: -0.25 },
  baja_buggy: { roofY: 1.568, roofZ: -0.15 },
  porsche_911: { roofY: 1.283, roofZ: -0.10 },
};

function srgbToLinear(c: number): number {
  const clamped = c < 0 ? 0 : c > 1 ? 1 : c;
  return clamped <= 0.04045 ? clamped / 12.92 : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

function dist3(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface SurfaceAnchorSample {
  position: Vector3;
  normal: Vector3;
}

function sampleLocalSurfaceAnchor(
  pos: Float32Array,
  normals: Float32Array,
  vertCount: number,
  target: readonly [number, number, number],
  radius: number,
  fallbackNormal: Vector3,
): SurfaceAnchorSample {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let wSum = 0;

  let bestIdx = 0;
  let bestD = Infinity;

  for (let i = 0; i < vertCount; i++) {
    const vx = pos[i * 3];
    const vy = pos[i * 3 + 1];
    const vz = pos[i * 3 + 2];
    const d = dist3(vx, vy, vz, target[0], target[1], target[2]);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
    if (d < radius) {
      const w = 1 - d / radius;
      sx += vx * w;
      sy += vy * w;
      sz += vz * w;
      nx += normals[i * 3] * w;
      ny += normals[i * 3 + 1] * w;
      nz += normals[i * 3 + 2] * w;
      wSum += w;
    }
  }

  const p =
    wSum > 0
      ? new Vector3(sx / wSum, sy / wSum, sz / wSum)
      : new Vector3(pos[bestIdx * 3], pos[bestIdx * 3 + 1], pos[bestIdx * 3 + 2]);

  const n =
    wSum > 0 && Math.hypot(nx, ny, nz) > 1e-4
      ? new Vector3(nx, ny, nz).normalize()
      : fallbackNormal.clone().normalize();

  return { position: p, normal: n };
}

function cleanAndGradeFoxMesh(mesh: Mesh): {
  pos: Float32Array;
  normals: Float32Array;
  vertCount: number;
} | null {
  const rawPos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const rawIndices = mesh.getIndices();
  if (!rawPos || !rawIndices || rawIndices.length < 3) return null;

  const vertCount = Math.floor(rawPos.length / 3);
  const pos = new Float32Array(rawPos);

  // 1. Filter zero-area degenerate triangles so they cannot corrupt adjacent normals
  const cleanIndices: number[] = [];
  for (let t = 0; t + 2 < rawIndices.length; t += 3) {
    const i0 = rawIndices[t];
    const i1 = rawIndices[t + 1];
    const i2 = rawIndices[t + 2];
    if (i0 === i1 || i1 === i2 || i0 === i2) continue;
    const ax = pos[i0 * 3];
    const ay = pos[i0 * 3 + 1];
    const az = pos[i0 * 3 + 2];
    const ux = pos[i1 * 3] - ax;
    const uy = pos[i1 * 3 + 1] - ay;
    const uz = pos[i1 * 3 + 2] - az;
    const vx = pos[i2 * 3] - ax;
    const vy = pos[i2 * 3 + 1] - ay;
    const vz = pos[i2 * 3 + 2] - az;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-13) continue;
    cleanIndices.push(i0, i1, i2);
  }

  // 2. Fix inverted winding using signed volume around mesh centroid
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < vertCount; i++) {
    cx += pos[i * 3];
    cy += pos[i * 3 + 1];
    cz += pos[i * 3 + 2];
  }
  if (vertCount > 0) {
    cx /= vertCount;
    cy /= vertCount;
    cz /= vertCount;
  }

  let signedVol = 0;
  for (let t = 0; t + 2 < cleanIndices.length; t += 3) {
    const i0 = cleanIndices[t] * 3;
    const i1 = cleanIndices[t + 1] * 3;
    const i2 = cleanIndices[t + 2] * 3;
    const ax = pos[i0] - cx;
    const ay = pos[i0 + 1] - cy;
    const az = pos[i0 + 2] - cz;
    const bx = pos[i1] - cx;
    const by = pos[i1 + 1] - cy;
    const bz = pos[i1 + 2] - cz;
    const dx = pos[i2] - cx;
    const dy = pos[i2 + 1] - cy;
    const dz = pos[i2 + 2] - cz;
    signedVol +=
      ax * (by * dz - bz * dy) -
      ay * (bx * dz - bz * dx) +
      az * (bx * dy - by * dx);
  }
  if (signedVol < 0) {
    for (let t = 0; t + 2 < cleanIndices.length; t += 3) {
      const tmp = cleanIndices[t + 1];
      cleanIndices[t + 1] = cleanIndices[t + 2];
      cleanIndices[t + 2] = tmp;
    }
  }
  mesh.setIndices(cleanIndices, null, false);

  // 3. Build vertex neighbor graph + weld position buckets for smooth normals & seam denoising
  const neighbors: number[][] = Array.from({ length: vertCount }, () => []);
  const addEdge = (a: number, b: number) => {
    if (a === b) return;
    if (!neighbors[a].includes(b)) neighbors[a].push(b);
    if (!neighbors[b].includes(a)) neighbors[b].push(a);
  };
  for (let t = 0; t + 2 < cleanIndices.length; t += 3) {
    const i0 = cleanIndices[t];
    const i1 = cleanIndices[t + 1];
    const i2 = cleanIndices[t + 2];
    addEdge(i0, i1);
    addEdge(i1, i2);
    addEdge(i2, i0);
  }
  const weldMap = new Map<string, number[]>();
  for (let i = 0; i < vertCount; i++) {
    const key = `${Math.round(pos[i * 3] * 2500)}_${Math.round(pos[i * 3 + 1] * 2500)}_${Math.round(pos[i * 3 + 2] * 2500)}`;
    let bucket = weldMap.get(key);
    if (!bucket) {
      bucket = [];
      weldMap.set(key, bucket);
    }
    bucket.push(i);
  }
  for (const bucket of weldMap.values()) {
    if (bucket.length > 1) {
      for (let a = 0; a < bucket.length; a++) {
        for (let b = a + 1; b < bucket.length; b++) {
          addEdge(bucket[a], bucket[b]);
        }
      }
    }
  }

  // 4. Compute outward smooth normals + 2 Laplacian normal smoothing passes
  let normals = new Float32Array(vertCount * 3);
  VertexData.ComputeNormals(pos, cleanIndices, normals, { useRightHandedSystem: true });
  for (let pass = 0; pass < 2; pass++) {
    const nextNormals = new Float32Array(vertCount * 3);
    for (let i = 0; i < vertCount; i++) {
      let nx = normals[i * 3] * 1.5;
      let ny = normals[i * 3 + 1] * 1.5;
      let nz = normals[i * 3 + 2] * 1.5;
      const nb = neighbors[i];
      for (let k = 0; k < nb.length; k++) {
        const j = nb[k];
        nx += normals[j * 3];
        ny += normals[j * 3 + 1];
        nz += normals[j * 3 + 2];
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      nextNormals[i * 3] = nx / len;
      nextNormals[i * 3 + 1] = ny / len;
      nextNormals[i * 3 + 2] = nz / len;
    }
    normals = nextNormals;
  }
  mesh.setVerticesData(VertexBuffer.NormalKind, normals, false);

  // 5. Clean up vertex colors: denoise tail/body/cheek seam speckles, restore face symmetry, sRGB -> Linear
  const rawColors = mesh.getVerticesData(VertexBuffer.ColorKind);
  if (!rawColors || rawColors.length < vertCount * 3) {
    mesh.hasVertexAlpha = false;
    return { pos, normals, vertCount };
  }
  const stride = Math.round(rawColors.length / vertCount);
  let srgbWork = new Float32Array(vertCount * 3);
  for (let i = 0; i < vertCount; i++) {
    srgbWork[i * 3] = rawColors[i * stride];
    srgbWork[i * 3 + 1] = rawColors[i * stride + 1];
    srgbWork[i * 3 + 2] = rawColors[i * stride + 2];
  }

  // Pass A (2 iterations): Remove isolated dark seam scribbles across tail, torso, cheeks & limbs
  for (let iter = 0; iter < 2; iter++) {
    const next = new Float32Array(srgbWork);
    for (let i = 0; i < vertCount; i++) {
      const vx = pos[i * 3];
      const vy = pos[i * 3 + 1];
      const vz = pos[i * 3 + 2];
      if (vy > 0.34) continue; // preserve dark ear tips
      if (
        dist3(vx, vy, vz, FOX_EYE_L[0], FOX_EYE_L[1], FOX_EYE_L[2]) < 0.036 ||
        dist3(vx, vy, vz, FOX_EYE_R[0], FOX_EYE_R[1], FOX_EYE_R[2]) < 0.036 ||
        dist3(vx, vy, vz, FOX_NOSE[0], FOX_NOSE[1], FOX_NOSE[2]) < 0.032
      ) {
        continue;
      }
      const nb = neighbors[i];
      if (nb.length === 0) continue;
      const selfLuma =
        0.299 * srgbWork[i * 3] + 0.587 * srgbWork[i * 3 + 1] + 0.114 * srgbWork[i * 3 + 2];
      let avgR = 0;
      let avgG = 0;
      let avgB = 0;
      for (let k = 0; k < nb.length; k++) {
        const j = nb[k];
        avgR += srgbWork[j * 3];
        avgG += srgbWork[j * 3 + 1];
        avgB += srgbWork[j * 3 + 2];
      }
      avgR /= nb.length;
      avgG /= nb.length;
      avgB /= nb.length;
      const nbLuma = 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;
      if (nbLuma > 0.11 && selfLuma < nbLuma * 0.72) {
        next[i * 3] = avgR;
        next[i * 3 + 1] = avgG;
        next[i * 3 + 2] = avgB;
      }
    }
    srgbWork = next;
  }

  // Pass B: Convert sRGB -> Linear + Red-Fox Palette Grading + Face Detail Restoration
  const linearOut = new Float32Array(vertCount * 4);
  for (let i = 0; i < vertCount; i++) {
    const vx = pos[i * 3];
    const vy = pos[i * 3 + 1];
    const vz = pos[i * 3 + 2];

    let rS = srgbWork[i * 3];
    let gS = srgbWork[i * 3 + 1];
    let bS = srgbWork[i * 3 + 2];

    // Neutralize pinkish/rosy smudge on nose bridge toward warm fox orange
    const dBridge = dist3(vx, vy, vz, FOX_NOSE_BRIDGE[0], FOX_NOSE_BRIDGE[1], FOX_NOSE_BRIDGE[2]);
    if (dBridge < 0.042) {
      const wBridge = (1 - smoothstep(0.010, 0.042, dBridge)) * 0.85;
      rS = rS * (1 - wBridge) + 0.72 * wBridge;
      gS = gS * (1 - wBridge) + 0.37 * wBridge;
      bS = bS * (1 - wBridge) + 0.16 * wBridge;
    }

    // Deep symmetric eye sockets under the sculpted 3D eyes
    const dEyeL = dist3(vx, vy, vz, FOX_EYE_L[0], FOX_EYE_L[1], FOX_EYE_L[2]);
    const dEyeR = dist3(vx, vy, vz, FOX_EYE_R[0], FOX_EYE_R[1], FOX_EYE_R[2]);
    const dEye = Math.min(dEyeL, dEyeR);
    if (dEye < 0.032) {
      const wEye = 1 - smoothstep(0.014, 0.032, dEye);
      rS *= 1 - wEye * 0.92;
      gS *= 1 - wEye * 0.94;
      bS *= 1 - wEye * 0.94;
    }

    // Crisp dark obsidian snout tip under the sculpted 3D wet nose
    const dNose = dist3(vx, vy, vz, FOX_NOSE[0], FOX_NOSE[1], FOX_NOSE[2]);
    if (dNose < 0.030) {
      const wNose = 1 - smoothstep(0.013, 0.030, dNose);
      rS *= 1 - wNose * 0.92;
      gS *= 1 - wNose * 0.93;
      bS *= 1 - wNose * 0.93;
    }

    // Convert from sRGB to true Linear space
    let r = srgbToLinear(rS);
    let g = srgbToLinear(gS);
    let b = srgbToLinear(bS);

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const chroma = maxC - minC;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    if (r > b * 1.14 && luma > 0.03) {
      // Rich, vivid red-fox russet/copper coat
      const warmth = smoothstep(0.015, 0.12, r - b);
      r = Math.min(1, r * (1.06 + 0.26 * warmth));
      g = Math.min(1, g * (0.98 - 0.14 * warmth));
      b *= 1 - 0.64 * warmth;
    } else if (minC > 0.16 && chroma < 0.16) {
      // Cream chest ruff / cheeks / tail tip: bright warm golden-ivory without cool cast
      r = Math.min(1, r * 1.10);
      g = Math.min(1, g * 1.01);
      b *= 0.72;
    } else if (luma < 0.085) {
      // Deep velvet ear-tips, stockings, and socket liners
      r *= 0.62;
      g *= 0.58;
      b *= 0.56;
    }

    linearOut[i * 4] = r;
    linearOut[i * 4 + 1] = g;
    linearOut[i * 4 + 2] = b;
    linearOut[i * 4 + 3] = 1.0;
  }

  mesh.setVerticesData(VertexBuffer.ColorKind, linearOut, false);
  mesh.hasVertexAlpha = false;
  return { pos, normals, vertCount };
}

function addSculptedFoxFaceFeatures(
  scene: Scene,
  parentMesh: Mesh,
  pos: Float32Array,
  normals: Float32Array,
  vertCount: number,
  glowLayer: GlowLayer | null,
): void {
  const faceForwardFallback = new Vector3(-0.434, 0.05, -0.901).normalize();
  const eyeLSample = sampleLocalSurfaceAnchor(
    pos,
    normals,
    vertCount,
    FOX_EYE_L,
    0.018,
    new Vector3(-0.15, 0.05, -0.98),
  );
  const eyeRSample = sampleLocalSurfaceAnchor(
    pos,
    normals,
    vertCount,
    FOX_EYE_R,
    0.018,
    new Vector3(-0.55, 0.05, -0.83),
  );
  const noseSample = sampleLocalSurfaceAnchor(
    pos,
    normals,
    vertCount,
    FOX_NOSE,
    0.016,
    faceForwardFallback,
  );

  // Glossy dark amber-obsidian cornea material for crisp, lively eyes
  const eyeMat = new PBRMaterial('fox_eye_gloss_mat', scene);
  eyeMat.albedoColor = Color3.FromHexString('#140804');
  eyeMat.metallic = 0.04;
  eyeMat.roughness = 0.07;
  eyeMat.environmentIntensity = 0.95;
  eyeMat.directIntensity = 1.25;
  eyeMat.backFaceCulling = false;
  eyeMat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  eyeMat.alpha = 1.0;
  eyeMat.forceDepthWrite = true;
  eyeMat.clearCoat.isEnabled = true;
  eyeMat.clearCoat.intensity = 1.0;
  eyeMat.clearCoat.roughness = 0.03;
  eyeMat.clearCoat.indexOfRefraction = 1.52;

  // Bright warm specular catchlight glint dot
  const glintMat = new PBRMaterial('fox_eye_glint_mat', scene);
  glintMat.albedoColor = Color3.FromHexString('#fff9ef');
  glintMat.emissiveColor = Color3.FromHexString('#fff7e8');
  glintMat.emissiveIntensity = 1.35;
  glintMat.metallic = 0.0;
  glintMat.roughness = 0.08;
  glintMat.backFaceCulling = false;
  glintMat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  glintMat.alpha = 1.0;
  glintMat.forceDepthWrite = true;

  // Wet obsidian nose tip material
  const noseMat = new PBRMaterial('fox_nose_wet_mat', scene);
  noseMat.albedoColor = Color3.FromHexString('#120e10');
  noseMat.metallic = 0.02;
  noseMat.roughness = 0.14;
  noseMat.environmentIntensity = 0.85;
  noseMat.directIntensity = 1.15;
  noseMat.backFaceCulling = false;
  noseMat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  noseMat.alpha = 1.0;
  noseMat.forceDepthWrite = true;
  noseMat.clearCoat.isEnabled = true;
  noseMat.clearCoat.intensity = 0.90;
  noseMat.clearCoat.roughness = 0.07;

  const eyeConfigs = [
    { tag: 'L', sample: eyeLSample, outDir: new Vector3(-0.20, 0.08, -0.97).normalize() },
    { tag: 'R', sample: eyeRSample, outDir: new Vector3(-0.58, 0.08, -0.81).normalize() },
  ];

  for (const cfg of eyeConfigs) {
    const eyeOrb = MeshBuilder.CreateSphere(
      `fox_eye_orb_${cfg.tag}`,
      { diameter: 0.027, segments: 14 },
      scene,
    );
    eyeOrb.parent = parentMesh;
    // Slightly nestled into the socket so painted eyelids frame it naturally
    eyeOrb.position.copyFrom(cfg.sample.position).addInPlace(cfg.outDir.scale(0.0022));
    eyeOrb.scaling.set(1.06, 0.94, 0.94);
    eyeOrb.material = eyeMat;
    eyeOrb.isPickable = false;
    eyeOrb.receiveShadows = false;
    eyeOrb.hasVertexAlpha = false;
    glowLayer?.addExcludedMesh(eyeOrb);

    // Subtle upper-right catchlight dot for unmistakable living expression
    const sideRight = Vector3.Cross(Vector3.Up(), cfg.outDir).normalize();
    const glint = MeshBuilder.CreateSphere(
      `fox_eye_glint_${cfg.tag}`,
      { diameter: 0.0062, segments: 8 },
      scene,
    );
    glint.parent = eyeOrb;
    glint.position
      .copyFrom(cfg.outDir.scale(0.0112))
      .addInPlace(new Vector3(0, 0.0045, 0))
      .addInPlace(sideRight.scale(0.0032));
    glint.material = glintMat;
    glint.isPickable = false;
    glint.receiveShadows = false;
    glint.hasVertexAlpha = false;
    glowLayer?.addExcludedMesh(glint);
  }

  const noseTip = MeshBuilder.CreateSphere(
    'fox_nose_tip',
    { diameter: 0.026, segments: 14 },
    scene,
  );
  noseTip.parent = parentMesh;
  noseTip.position.copyFrom(noseSample.position).addInPlace(faceForwardFallback.scale(0.0030));
  noseTip.scaling.set(1.16, 0.84, 0.92);
  noseTip.material = noseMat;
  noseTip.isPickable = false;
  noseTip.receiveShadows = false;
  noseTip.hasVertexAlpha = false;
  glowLayer?.addExcludedMesh(noseTip);
}

export function mountFoxShowcase(
  scene: Scene,
  container: AssetContainer,
  shadowGenerator: ShadowGenerator | null,
  glowLayer: GlowLayer | null,
): FoxShowcaseResult {
  const foxEntries = container.instantiateModelsToScene(
    (name) => `fox_${name}`,
    false,
    { doNotInstantiate: true },
  );
  const foxRoot = new TransformNode('fox_showcase_root', scene);
  for (const rootNode of foxEntries.rootNodes) {
    rootNode.parent = foxRoot;
  }

  const foxMat = new PBRMaterial('fox_showcase_mat', scene);
  foxMat.albedoColor = Color3.White();
  foxMat.metallic = 0.0;
  foxMat.roughness = 0.78;
  foxMat.environmentIntensity = 0.52;
  foxMat.directIntensity = 1.15;
  // Disable backface culling + write full opaque depth so no triangle ever disappears or looks hollow/transparent
  foxMat.backFaceCulling = false;
  foxMat.twoSidedLighting = false;
  foxMat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  foxMat.alpha = 1.0;
  foxMat.disableDepthWrite = false;
  foxMat.forceDepthWrite = true;
  foxMat.needDepthPrePass = false;
  foxMat.enableSpecularAntiAliasing = true;
  foxMat.maxSimultaneousLights = 4;

  // Physical microfiber fur velvet sheen BRDF
  foxMat.sheen.isEnabled = true;
  foxMat.sheen.intensity = 0.72;
  foxMat.sheen.roughness = 0.48;
  foxMat.sheen.color = new Color3(1.0, 0.62, 0.28);

  new FoxFurShaderPlugin(foxMat);

  // Proportional rooftop mascot scale (~0.83 m tall), facing 3/4 toward the rear chase & fox cameras
  const baseScale = 0.88;
  foxRoot.scaling.setAll(baseScale);
  const localFaceYaw = Math.atan2(-0.434, -0.901);
  const targetRoofFaceYaw = Math.atan2(0.32, -0.947);
  const yawQuat = Quaternion.RotationYawPitchRoll(targetRoofFaceYaw - localFaceYaw, 0, 0);
  const liftHeadQuat = Quaternion.RotationAxis(new Vector3(0.901, 0, -0.434), -0.085);
  const baseQuat = yawQuat.multiply(liftHeadQuat);
  foxRoot.rotationQuaternion = baseQuat.clone();
  foxRoot.position.set(0, 0, 0);

  const childMeshes = foxRoot.getChildMeshes(false);
  let minY = Infinity;
  let maxY = -Infinity;

  for (const abstractMesh of childMeshes) {
    abstractMesh.isPickable = false;
    if (typeof abstractMesh.disableEdgesRendering === 'function') {
      abstractMesh.disableEdgesRendering();
    }
    if (!(abstractMesh instanceof Mesh)) continue;

    const cleaned = cleanAndGradeFoxMesh(abstractMesh);
    abstractMesh.material = foxMat;
    abstractMesh.hasVertexAlpha = false;
    abstractMesh.visibility = 1.0;
    // Cast shadows onto car & road; disable self-shadowing to prevent shadow-map acne on curved fur
    abstractMesh.receiveShadows = false;
    shadowGenerator?.addShadowCaster(abstractMesh, false);
    glowLayer?.addExcludedMesh(abstractMesh);

    if (cleaned) {
      addSculptedFoxFaceFeatures(
        scene,
        abstractMesh,
        cleaned.pos,
        cleaned.normals,
        cleaned.vertCount,
        glowLayer,
      );
    }
  }

  foxRoot.computeWorldMatrix(true);
  for (const abstractMesh of foxRoot.getChildMeshes(false)) {
    if (abstractMesh.getTotalVertices() === 0) continue;
    abstractMesh.computeWorldMatrix(true);
    const bb = abstractMesh.getBoundingInfo().boundingBox;
    if (bb.minimumWorld.y < minY) minY = bb.minimumWorld.y;
    if (bb.maximumWorld.y > maxY) maxY = bb.maximumWorld.y;
  }

  const footOffsetY = Number.isFinite(minY) ? -minY : 0.40;
  const foxHeight = Number.isFinite(minY) && Number.isFinite(maxY) ? Math.max(0.45, maxY - minY) : 0.83;

  const roofShadow = criarSombraContato(scene, 0.56, 0.56);
  roofShadow.name = 'fox_roof_shadow';
  roofShadow.rotationQuaternion = Quaternion.Identity();
  glowLayer?.addExcludedMesh(roofShadow);

  return {
    root: foxRoot,
    roofShadow,
    footOffsetY,
    height: foxHeight,
    baseAnchorY: 1.255,
    baseAnchorZ: -0.35,
    baseScale,
    baseQuat,
    leanQuat: Quaternion.Identity(),
    currentSteerLean: 0,
    currentPitchLean: 0,
  };
}

export function attachFoxToCar(
  fox: FoxShowcaseResult,
  ctrl: ChallengerMechanicsController,
): void {
  const anchor = CAR_ROOF_ANCHORS[ctrl.spec.id] ?? CAR_ROOF_ANCHORS.challenger;
  const bodyParent = ctrl.rig.bodyShell ?? ctrl.rig.root;
  fox.baseAnchorY = anchor.roofY;
  fox.baseAnchorZ = anchor.roofZ;
  fox.root.parent = bodyParent;
  fox.root.position.set(0, anchor.roofY + fox.footOffsetY, anchor.roofZ);
  fox.roofShadow.parent = bodyParent;
  fox.roofShadow.position.set(0, anchor.roofY + 0.002, anchor.roofZ);
  if (fox.roofShadow.rotationQuaternion) {
    fox.roofShadow.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
  }
}

export function updateFoxMotion(
  fox: FoxShowcaseResult,
  dt: number,
  speedMs: number,
  steerRad: number,
  elapsedSec: number,
): void {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  const lerpAlpha = 1 - Math.exp(-7.5 * safeDt);
  const absSpeed = Math.abs(speedMs);
  const speedNorm = Math.min(1, absSpeed / 36);
  const idleFactor = 1 - Math.min(1, absSpeed / 6);

  // 1. Subtle chest/body breathing rhythm keeping paws firmly planted on the roof
  const breath = Math.sin(elapsedSec * 2.6) * 0.013;
  const sy = fox.baseScale * (1 + breath);
  const sxz = fox.baseScale * (1 + breath * 0.42);
  fox.root.scaling.set(sxz, sy, sxz);
  fox.root.position.set(0, fox.baseAnchorY + fox.footOffsetY * (1 + breath), fox.baseAnchorZ);

  // 2. Curious idle head/body sway + responsive cornering & speed tuck lean
  const targetYawSway = idleFactor * Math.sin(elapsedSec * 0.95) * 0.065;
  const targetSteerLean = -steerRad * (0.28 + 0.35 * speedNorm) + idleFactor * Math.sin(elapsedSec * 1.45) * 0.022;
  const targetPitchLean = -0.07 * speedNorm + idleFactor * Math.sin(elapsedSec * 1.9) * 0.016;

  fox.currentSteerLean += (targetSteerLean - fox.currentSteerLean) * lerpAlpha;
  fox.currentPitchLean += (targetPitchLean - fox.currentPitchLean) * lerpAlpha;

  Quaternion.RotationYawPitchRollToRef(
    targetYawSway,
    fox.currentPitchLean,
    fox.currentSteerLean,
    fox.leanQuat,
  );
  if (!fox.root.rotationQuaternion) {
    fox.root.rotationQuaternion = fox.baseQuat.clone();
  }
  fox.leanQuat.multiplyToRef(fox.baseQuat, fox.root.rotationQuaternion);
}
