import {
  type AbstractMesh,
  Color3,
  type Material,
  Mesh,
  PBRMaterial,
  type Scene,
  type ShadowGenerator,
  type TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import { getAssetUrl, importGlbMeshes } from '../../utils/assets';

const ASSET_MODELS_DIR = getAssetUrl('assets/models/');

/** Spatial cell size (metres) used to split vegetation / rocks / grass into cullable chunks. */
const CHUNK_CELL = 220;

/** Near/far LOD distances (metres from camera to chunk AABB) for high quality. */
const BASE_NEAR_DIST = 210;
const BASE_GRASS_DIST = 135;
const LOD_HYSTERESIS = 16;

export type VegKind =
  | 'tree'
  | 'shrub'
  | 'rock'
  | 'outcrop'
  | 'deadwood'
  | 'flora'
  | 'grass'
  | 'pebble';

export interface VegTransform {
  pos: Vector3;
  yaw?: number;
  scale?: Vector3;
  color?: [number, number, number];
}

interface RawMeshData {
  /** Non-indexed triangle soup: 3 floats per vertex. */
  positions: Float32Array;
  normals: Float32Array;
  /** 4 floats per vertex (RGBA), already multiplied by material albedo. */
  colors: Float32Array;
}

interface LodSpec {
  /** Relative voxel grid for LOD0 (bigger = more detail). 0 keeps the mesh untouched. */
  nearGrid: number;
  /** Relative voxel grid for the far LOD. 0 keeps the mesh untouched; -1 omits it from far LOD. */
  farGrid: number;
}

const KIND_LOD: Record<VegKind, LodSpec> = {
  tree: { nearGrid: 18, farGrid: 4 },
  flora: { nearGrid: 18, farGrid: 4 },
  shrub: { nearGrid: 24, farGrid: 5 },
  rock: { nearGrid: 24, farGrid: 4 },
  outcrop: { nearGrid: 24, farGrid: 4 },
  deadwood: { nearGrid: 20, farGrid: 4 },
  grass: { nearGrid: 0, farGrid: -1 },
  pebble: { nearGrid: 0, farGrid: -1 },
};

interface PartTemplate {
  kind: VegKind;
  group: 'nature' | 'grass';
  /** Material override for the grass group (shared grassClumpMat). Nature group uses shared chunk material. */
  material: Material | null;
  raw: RawMeshData;
  lods: { near: RawMeshData; far: RawMeshData | null } | null;
  lodsPrepared: boolean;
}

interface CellBucket {
  ix: number;
  iz: number;
  entries: Map<PartTemplate, VegTransform[]>;
}

interface ChunkRec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  near: Mesh | null;
  far: Mesh | null;
  grass: Mesh | null;
  nearSelected: boolean;
  grassSelected: boolean;
}

interface BakeJob {
  cell: CellBucket;
  group: 'nature' | 'grass';
  tier: 'near' | 'far';
  entries: Array<{ part: PartTemplate; transforms: VegTransform[]; data: RawMeshData }>;
  totalVerts: number;
  outPos: Float32Array;
  outNrm: Float32Array;
  outCol: Float32Array;
  entryIdx: number;
  instIdx: number;
  writeV: number;
  done: boolean;
}

function inferKind(fileName: string, meshName: string, override?: VegKind): VegKind {
  if (override) return override;
  const f = fileName.toLowerCase();
  const n = meshName.toLowerCase();
  if (f.includes('rock_cluster')) return 'outcrop';
  if (f.includes('quat_rock')) return 'rock';
  if (f.includes('quat_stump') || f.includes('quat_log')) return 'deadwood';
  if (f.includes('quat_bush') || f.includes('quat_plant') || f.includes('quat_cactus')) return 'shrub';
  if (n.includes('trunk') || n.includes('canopy')) return 'tree';
  return 'tree';
}

function materialAlbedo(mat: Material | null | undefined): [number, number, number] {
  if (mat instanceof PBRMaterial && mat.albedoColor) {
    return [mat.albedoColor.r, mat.albedoColor.g, mat.albedoColor.b];
  }
  return [1, 1, 1];
}

function captureMeshData(mesh: Mesh, matRGB: [number, number, number]): RawMeshData | null {
  const pos = mesh.getVerticesData('position');
  if (!pos || pos.length < 9) return null;
  const nrm = mesh.getVerticesData('normal');
  const col = mesh.getVerticesData('color');
  const idx = mesh.getIndices();
  const vertexCount = Math.floor(pos.length / 3);
  const triCount = idx && idx.length ? Math.floor(idx.length / 3) : Math.floor(vertexCount / 3);
  if (triCount <= 0) return null;
  const outCount = triCount * 3;
  const outPos = new Float32Array(outCount * 3);
  const outNrm = new Float32Array(outCount * 3);
  const outCol = new Float32Array(outCount * 4);
  const colorStride = col ? Math.max(1, Math.floor(col.length / vertexCount)) : 0;
  const mr = matRGB[0];
  const mg = matRGB[1];
  const mb = matRGB[2];

  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const outV = t * 3 + k;
      const vi = idx && idx.length ? idx[t * 3 + k] : outV;
      const p3 = vi * 3;
      outPos[outV * 3] = pos[p3];
      outPos[outV * 3 + 1] = pos[p3 + 1];
      outPos[outV * 3 + 2] = pos[p3 + 2];
      if (nrm && nrm.length >= vertexCount * 3) {
        outNrm[outV * 3] = nrm[p3];
        outNrm[outV * 3 + 1] = nrm[p3 + 1];
        outNrm[outV * 3 + 2] = nrm[p3 + 2];
      }
      if (col && colorStride >= 3) {
        const ci = vi * colorStride;
        outCol[outV * 4] = col[ci] * mr;
        outCol[outV * 4 + 1] = col[ci + 1] * mg;
        outCol[outV * 4 + 2] = col[ci + 2] * mb;
        outCol[outV * 4 + 3] = 1;
      } else {
        outCol[outV * 4] = mr;
        outCol[outV * 4 + 1] = mg;
        outCol[outV * 4 + 2] = mb;
        outCol[outV * 4 + 3] = 1;
      }
    }
    if (!nrm || nrm.length < vertexCount * 3) {
      // Fallback flat face normal.
      const a = t * 9;
      const ux = outPos[a + 3] - outPos[a];
      const uy = outPos[a + 4] - outPos[a + 1];
      const uz = outPos[a + 5] - outPos[a + 2];
      const vx = outPos[a + 6] - outPos[a];
      const vy = outPos[a + 7] - outPos[a + 1];
      const vz = outPos[a + 8] - outPos[a + 2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      for (let k = 0; k < 3; k++) {
        const o = (t * 3 + k) * 3;
        outNrm[o] = nx;
        outNrm[o + 1] = ny;
        outNrm[o + 2] = nz;
      }
    }
  }
  return { positions: outPos, normals: outNrm, colors: outCol };
}

/** Vertex-clustering decimation for flat-shaded triangle soups (keeps vertex colours). */
function decimateRaw(raw: RawMeshData, gridDiv: number): RawMeshData {
  const pos = raw.positions;
  const col = raw.colors;
  const vCount = Math.floor(pos.length / 3);
  if (gridDiv <= 0 || vCount < 24) return raw;

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i];
    const y = pos[i + 1];
    const z = pos[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const maxDim = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  if (!(maxDim > 1e-5)) return raw;
  const cell = maxDim / gridDiv;
  const inv = 1 / cell;
  // 3D voxel key packed into a single integer (gridDiv <= 64 -> coords 0..64).
  const PACK = 128;
  const clusterIndex = new Map<number, number>();
  const vmap = new Int32Array(vCount);
  const cx: number[] = [];
  const cy: number[] = [];
  const cz: number[] = [];
  const cr: number[] = [];
  const cg: number[] = [];
  const cb: number[] = [];
  const cn: number[] = [];

  for (let v = 0; v < vCount; v++) {
    const x = pos[v * 3];
    const y = pos[v * 3 + 1];
    const z = pos[v * 3 + 2];
    const gx = Math.round((x - minX) * inv);
    const gy = Math.round((y - minY) * inv);
    const gz = Math.round((z - minZ) * inv);
    const key = (gx * PACK + gy) * PACK + gz;
    let ci = clusterIndex.get(key);
    if (ci === undefined) {
      ci = cx.length;
      clusterIndex.set(key, ci);
      cx.push(0);
      cy.push(0);
      cz.push(0);
      cr.push(0);
      cg.push(0);
      cb.push(0);
      cn.push(0);
    }
    cx[ci] += x;
    cy[ci] += y;
    cz[ci] += z;
    cr[ci] += col[v * 4];
    cg[ci] += col[v * 4 + 1];
    cb[ci] += col[v * 4 + 2];
    cn[ci] += 1;
    vmap[v] = ci;
  }
  const clusterCount = cx.length;
  for (let i = 0; i < clusterCount; i++) {
    const n = cn[i] || 1;
    cx[i] /= n;
    cy[i] /= n;
    cz[i] /= n;
    cr[i] /= n;
    cg[i] /= n;
    cb[i] /= n;
  }

  const outP: number[] = [];
  const outN: number[] = [];
  const outC: number[] = [];
  const minArea = cell * cell * 0.015;
  const triCount = Math.floor(vCount / 3);
  for (let t = 0; t < triCount; t++) {
    const a = vmap[t * 3];
    const b = vmap[t * 3 + 1];
    const c = vmap[t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    const ux = cx[b] - cx[a];
    const uy = cy[b] - cy[a];
    const uz = cz[b] - cz[a];
    const vx = cx[c] - cx[a];
    const vy = cy[c] - cy[a];
    const vz = cz[c] - cz[a];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < minArea) continue;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    outP.push(cx[a], cy[a], cz[a], cx[b], cy[b], cz[b], cx[c], cy[c], cz[c]);
    outN.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    outC.push(
      cr[a], cg[a], cb[a], 1,
      cr[b], cg[b], cb[b], 1,
      cr[c], cg[c], cb[c], 1,
    );
  }
  if (outP.length < 9) return raw;
  return {
    positions: new Float32Array(outP),
    normals: new Float32Array(outN),
    colors: new Float32Array(outC),
  };
}

interface QualityLookup {
  getResolvedGraphicsQuality?: () => string;
}

function qualityScale(scene: Scene): number {
  const globalObj = globalThis as unknown as { __dbgStudio?: QualityLookup };
  let resolved: string | undefined;
  try {
    const dbg = globalObj.__dbgStudio;
    if (dbg && typeof dbg.getResolvedGraphicsQuality === 'function') {
      resolved = dbg.getResolvedGraphicsQuality();
    }
  } catch {
    resolved = undefined;
  }
  let scale = 1;
  if (resolved === 'performance') scale = 0.66;
  else if (resolved === 'balanced') scale = 0.82;
  else if (resolved === 'ultra') scale = 1.04;
  if (isMobileLike()) scale *= 0.78;
  // Scene fallback if no resolved quality is available (still keeps mobile cheaper).
  if (!scene.isDisposed && resolved === undefined) scale = 0.92;
  return scale;
}

function isMobileLike(): boolean {
  try {
    if (typeof navigator === 'undefined') return false;
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')) return true;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) < 900) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

class VegChunkManager {
  readonly scene: Scene;
  readonly cells = new Map<number, CellBucket>();
  private pending = 0;
  private finalized = false;
  private building = false;
  private buildTimer: number | null = null;
  private updateObserver: { remove(): void } | null = null;
  private lastUpdate = -1e9;
  private lastCamX = Infinity;
  private lastCamZ = Infinity;
  private natureMat: PBRMaterial | null = null;
  private grassMat: Material | null = null;
  private jobs: BakeJob[] = [];
  private jobIndex = 0;
  private pendingChunkRecs = new Map<string, ChunkRec>();
  private recs: ChunkRec[] = [];

  constructor(scene: Scene) {
    this.scene = scene;
    scene.onDisposeObservable.add(() => this.cleanup());
  }

  addPending(delta: number): void {
    this.pending += delta;
  }

  get finalizing(): boolean {
    return this.finalized || this.building;
  }

  private cleanup(): void {
    if (this.buildTimer !== null) {
      window.clearTimeout(this.buildTimer);
      this.buildTimer = null;
    }
    if (this.updateObserver) {
      this.updateObserver.remove();
      this.updateObserver = null;
    }
    this.jobs = [];
    this.cells.clear();
    this.recs = [];
    this.pendingChunkRecs.clear();
  }

  registerTemplate(
    raw: RawMeshData,
    kind: VegKind,
    group: 'nature' | 'grass',
    material: Material | null,
    transforms: VegTransform[],
  ): void {
    if (transforms.length === 0) return;
    if (group === 'grass' && material) this.grassMat = material;
    const part: PartTemplate = { kind, group, material, raw, lods: null, lodsPrepared: false };
    for (let i = 0; i < transforms.length; i++) {
      const tr = transforms[i];
      if (!tr || !tr.pos) continue;
      const ix = Math.floor(tr.pos.x / CHUNK_CELL);
      const iz = Math.floor(tr.pos.z / CHUNK_CELL);
      const key = this.cellKey(ix, iz);
      let bucket = this.cells.get(key);
      if (!bucket) {
        bucket = { ix, iz, entries: new Map() };
        this.cells.set(key, bucket);
      }
      let list = bucket.entries.get(part);
      if (!list) {
        list = [];
        bucket.entries.set(part, list);
      }
      list.push(tr);
    }
  }

  private cellKey(ix: number, iz: number): number {
    return (ix + 512) * 2048 + (iz + 512);
  }

  private getNatureMaterial(): PBRMaterial {
    if (!this.natureMat) {
      const mat = new PBRMaterial('vegChunkNatureMat', this.scene);
      mat.albedoColor = Color3.White();
      mat.metallic = 0;
      mat.roughness = 0.94;
      mat.specularIntensity = 0.16;
      mat.environmentIntensity = 0.32;
      mat.directIntensity = 1.0;
      mat.backFaceCulling = false;
      mat.twoSidedLighting = true;
      mat.maxSimultaneousLights = 4;
      mat.enableSpecularAntiAliasing = false;
      this.natureMat = mat;
    }
    return this.natureMat;
  }

  scheduleFinalize(): void {
    if (this.finalized || this.building) return;
    if (this.pending > 0) return;
    if (this.cells.size === 0) return;
    if (this.buildTimer !== null) return;
    if (this.scene.isDisposed) return;
    this.buildTimer = window.setTimeout(() => {
      this.buildTimer = null;
      if (this.finalized || this.building || this.scene.isDisposed) return;
      this.startBuild();
    }, 0);
  }

  private prepareLods(part: PartTemplate): void {
    if (part.lodsPrepared) return;
    part.lodsPrepared = true;
    const spec = KIND_LOD[part.kind];
    const near = spec.nearGrid > 0 ? decimateRaw(part.raw, spec.nearGrid) : part.raw;
    const far = spec.farGrid > 0 ? decimateRaw(part.raw, spec.farGrid) : spec.farGrid === 0 ? part.raw : null;
    part.lods = { near, far };
  }

  private startBuild(): void {
    if (this.building || this.finalized) return;
    this.building = true;
    // Prepare LOD templates (small: only template geometry, a few tens of thousands of triangles).
    for (const bucket of this.cells.values()) {
      for (const part of bucket.entries.keys()) this.prepareLods(part);
    }
    // Build time-sliced bake jobs (one per chunk / group / tier).
    const buckets = Array.from(this.cells.values());
    // Build cells nearest to origin first (start/finish straight) so the menu/start grid fills first.
    buckets.sort((a, b) => (a.ix * a.ix + a.iz * a.iz) - (b.ix * b.ix + b.iz * b.iz));
    for (const bucket of buckets) {
      this.pushJobsForBucket(bucket, 'nature', 'near');
      this.pushJobsForBucket(bucket, 'nature', 'far');
      this.pushJobsForBucket(bucket, 'grass', 'near');
    }
    this.cells.clear();
    // Ensure the shared nature material exists before assigning meshes.
    this.getNatureMaterial();
    this.pumpBuild();
  }

  private pushJobsForBucket(bucket: CellBucket, group: 'nature' | 'grass', tier: 'near' | 'far'): void {
    const entries: Array<{ part: PartTemplate; transforms: VegTransform[]; data: RawMeshData }> = [];
    let totalVerts = 0;
    for (const [part, transforms] of bucket.entries) {
      if (part.group !== group) continue;
      const lods = part.lods;
      if (!lods) continue;
      if (tier === 'near' && group === 'grass' && part.kind !== 'grass') continue;
      const data = tier === 'near' ? lods.near : lods.far;
      if (!data) continue;
      entries.push({ part, transforms, data });
      totalVerts += Math.floor(data.positions.length / 3) * transforms.length;
    }
    if (entries.length === 0 || totalVerts === 0) return;
    this.jobs.push({
      cell: bucket,
      group,
      tier,
      entries,
      totalVerts,
      outPos: new Float32Array(totalVerts * 3),
      outNrm: new Float32Array(totalVerts * 3),
      outCol: new Float32Array(totalVerts * 4),
      entryIdx: 0,
      instIdx: 0,
      writeV: 0,
      done: false,
    });
  }

  private pumpBuild = (): void => {
    if (this.scene.isDisposed) {
      this.cleanup();
      return;
    }
    const frameBudget = 4.0;
    const start = performance.now();
    const deadline = start + frameBudget;
    while (this.jobIndex < this.jobs.length) {
      const job = this.jobs[this.jobIndex];
      this.processJobSlice(job, deadline);
      if (!job.done) break;
      this.finishJob(job);
      this.jobs[this.jobIndex] = null as unknown as BakeJob;
      this.jobIndex++;
    }
    if (this.jobIndex >= this.jobs.length) {
      this.jobs = [];
      this.completeBuild();
    } else if (performance.now() < deadline) {
      // More work but slice ended early (should not happen); yield anyway.
      this.buildTimer = window.setTimeout(this.pumpBuild, 0);
    } else {
      this.buildTimer = window.setTimeout(this.pumpBuild, 0);
    }
  };

  private processJobSlice(job: BakeJob, deadline: number): void {
    const outP = job.outPos;
    const outN = job.outNrm;
    const outC = job.outCol;
    while (job.entryIdx < job.entries.length) {
      const entry = job.entries[job.entryIdx];
      const { data, transforms } = entry;
      const srcP = data.positions;
      const srcN = data.normals;
      const srcC = data.colors;
      const srcVerts = Math.floor(srcP.length / 3);
      while (job.instIdx < transforms.length) {
        const tr = transforms[job.instIdx];
        const yaw = tr.yaw ?? 0;
        const cy = Math.cos(yaw);
        const sy = Math.sin(yaw);
        const sc = tr.scale;
        const sx = sc ? sc.x : 1;
        const syc = sc ? sc.y : 1;
        const sz = sc ? sc.z : 1;
        const px = tr.pos.x;
        const py = tr.pos.y;
        const pz = tr.pos.z;
        const icol = tr.color;
        const ir = icol ? icol[0] : 1;
        const ig = icol ? icol[1] : 1;
        const ib = icol ? icol[2] : 1;
        let v = job.writeV;
        const baseV = v;
        for (let i = 0; i < srcVerts; i++) {
          const p3 = i * 3;
          const x = srcP[p3] * sx;
          const y = srcP[p3 + 1] * syc;
          const z = srcP[p3 + 2] * sz;
          outP[v * 3] = x * cy + z * sy + px;
          outP[v * 3 + 1] = y + py;
          outP[v * 3 + 2] = -x * sy + z * cy + pz;

          const nx = srcN[p3] * sx;
          const ny = srcN[p3 + 1] * syc;
          const nz = srcN[p3 + 2] * sz;
          const rx = nx * cy + nz * sy;
          const rz = -nx * sy + nz * cy;
          const nl = Math.hypot(rx, ny, rz) || 1;
          outN[v * 3] = rx / nl;
          outN[v * 3 + 1] = ny / nl;
          outN[v * 3 + 2] = rz / nl;

          const c4 = i * 4;
          outC[v * 4] = srcC[c4] * ir;
          outC[v * 4 + 1] = srcC[c4 + 1] * ig;
          outC[v * 4 + 2] = srcC[c4 + 2] * ib;
          outC[v * 4 + 3] = 1;
          v++;
        }
        job.writeV = v;
        job.instIdx++;
        if (performance.now() >= deadline) return;
      }
      job.entryIdx++;
      job.instIdx = 0;
    }
    job.done = true;
  }

  private finishJob(job: BakeJob): void {
    const scene = this.scene;
    if (scene.isDisposed) return;
    const mesh = new Mesh(
      `vegChunk_${job.group}_${job.tier}_${job.cell.ix}_${job.cell.iz}`,
      scene,
    );
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.alwaysSelectAsActiveMesh = false;
    mesh.useVertexColors = true;
    mesh.hasVertexAlpha = false;
    const indices = new Uint32Array(job.totalVerts);
    for (let i = 0; i < job.totalVerts; i++) indices[i] = i;
    const vd = new VertexData();
    vd.positions = job.outPos;
    vd.normals = job.outNrm;
    vd.colors = job.outCol;
    vd.indices = indices;
    vd.applyToMesh(mesh, false);
    mesh.disableEdgesRendering();
    const x0 = job.cell.ix * CHUNK_CELL;
    const z0 = job.cell.iz * CHUNK_CELL;
    const key = `${job.cell.ix}_${job.cell.iz}`;
    let rec = this.pendingChunkRecs.get(key);
    if (!rec) {
      rec = {
        x0,
        z0,
        x1: x0 + CHUNK_CELL,
        z1: z0 + CHUNK_CELL,
        near: null,
        far: null,
        grass: null,
        nearSelected: true,
        grassSelected: true,
      };
      this.pendingChunkRecs.set(key, rec);
      this.recs.push(rec);
    }
    if (job.group === 'grass') {
      mesh.material = this.grassMat ?? this.getNatureMaterial();
      rec.grass = mesh;
    } else {
      mesh.material = this.getNatureMaterial();
      if (job.tier === 'near') rec.near = mesh;
      else rec.far = mesh;
    }
    // Re-parent (world root is an identity node) and freeze once bounds are computed.
    mesh.parent = this.getWorldParent();
    mesh.position.set(0, 0, 0);
    mesh.scaling.set(1, 1, 1);
    mesh.computeWorldMatrix(true);
    mesh.refreshBoundingInfo();
    mesh.freezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = true;
    // Apply current visibility/LOD immediately.
    const cam = scene.activeCamera;
    if (cam) this.applyChunkVisibility(rec, cam.globalPosition.x, cam.globalPosition.z, qualityScale(scene));
    else {
      if (rec.near) rec.near.setEnabled(true);
      if (rec.far) rec.far.setEnabled(false);
      if (rec.grass) rec.grass.setEnabled(true);
    }
  }

  private worldParent: TransformNode | null = null;
  setWorldParent(parent: TransformNode): void {
    this.worldParent = parent;
  }
  private getWorldParent(): TransformNode | null {
    return this.worldParent;
  }

  private completeBuild(): void {
    this.finalized = true;
    this.building = false;
    this.jobs = [];
    // Freeze shared material after every chunk mesh is bound.
    if (this.natureMat && !this.natureMat.isFrozen) {
      this.natureMat.freeze();
    }
    if (!this.scene.isDisposed) {
      this.updateObserver = this.scene.onBeforeRenderObservable.add(() => this.tick());
      const cam = this.scene.activeCamera;
      if (cam) this.updateAll(cam.globalPosition.x, cam.globalPosition.z);
    }
  }

  private tick(): void {
    if (this.scene.isDisposed) return;
    const cam = this.scene.activeCamera;
    if (!cam) return;
    const now = performance.now();
    const cx = cam.globalPosition.x;
    const cz = cam.globalPosition.z;
    if (now - this.lastUpdate < 90 && Math.abs(cx - this.lastCamX) + Math.abs(cz - this.lastCamZ) < 5) {
      return;
    }
    this.lastUpdate = now;
    this.lastCamX = cx;
    this.lastCamZ = cz;
    this.updateAll(cx, cz);
  }

  private updateAll(camX: number, camZ: number): void {
    const scale = qualityScale(this.scene);
    for (let i = 0; i < this.recs.length; i++) {
      this.applyChunkVisibility(this.recs[i], camX, camZ, scale);
    }
  }

  private applyChunkVisibility(rec: ChunkRec, camX: number, camZ: number, scale: number): void {
    const dx = camX < rec.x0 ? rec.x0 - camX : camX > rec.x1 ? camX - rec.x1 : 0;
    const dz = camZ < rec.z0 ? rec.z0 - camZ : camZ > rec.z1 ? camZ - rec.z1 : 0;
    const dist = Math.hypot(dx, dz);
    const nearThreshold = BASE_NEAR_DIST * scale;
    if (rec.nearSelected) {
      if (dist > nearThreshold + LOD_HYSTERESIS) rec.nearSelected = false;
    } else if (dist < nearThreshold - LOD_HYSTERESIS) {
      rec.nearSelected = true;
    }
    if (rec.near && rec.near.isEnabled() !== rec.nearSelected) rec.near.setEnabled(rec.nearSelected);
    if (rec.far && rec.far.isEnabled() !== !rec.nearSelected) rec.far.setEnabled(!rec.nearSelected);
    const grassThreshold = BASE_GRASS_DIST * scale;
    if (rec.grassSelected) {
      if (dist > grassThreshold + 6) rec.grassSelected = false;
    } else if (dist < grassThreshold - 6) {
      rec.grassSelected = true;
    }
    if (rec.grass && rec.grass.isEnabled() !== rec.grassSelected) rec.grass.setEnabled(rec.grassSelected);
  }
}

const managers = new WeakMap<Scene, VegChunkManager>();

function getOrCreateManager(scene: Scene): VegChunkManager {
  let mgr = managers.get(scene);
  if (!mgr || mgr.finalizing) {
    // A finished manager keeps its built chunks; a new queue batch (e.g. rebuilt world) gets its own.
    mgr = new VegChunkManager(scene);
    managers.set(scene, mgr);
  }
  return mgr;
}

export function queueVegGlb(
  scene: Scene,
  worldParent: TransformNode,
  fileName: string,
  selectTransforms: (meshName: string) => VegTransform[] | null,
  options?: {
    kind?: VegKind;
    transformMesh?: (mesh: Mesh) => void;
    shadowGenerator?: ShadowGenerator | null;
  },
): void {
  const mgr = getOrCreateManager(scene);
  mgr.setWorldParent(worldParent);
  mgr.addPending(1);
  importGlbMeshes(ASSET_MODELS_DIR, fileName, scene)
    .then((result) => {
      const mgrNow = mgr;
      try {
        if (scene.isDisposed) return;
        const meshes = result.meshes;
        const pendingParts: Array<{ raw: RawMeshData; transforms: VegTransform[]; kind: VegKind }> = [];
        const toDispose: AbstractMesh[] = [];
        const materials = new Set<Material>();
        for (const item of meshes) {
          if (!(item instanceof Mesh) || item.getTotalVertices() === 0) continue;
          const mesh = item;
          const transforms = selectTransforms(mesh.name);
          if (!transforms || transforms.length === 0) {
            toDispose.push(mesh);
            continue;
          }
          mesh.computeWorldMatrix(true);
          mesh.bakeTransformIntoVertices(mesh.computeWorldMatrix(true));
          if (options?.transformMesh) options.transformMesh(mesh);
          mesh.isPickable = false;
          try {
            mesh.convertToFlatShadedMesh();
          } catch {
            // already flat / non-convertible
          }
          const rgb = materialAlbedo(mesh.material);
          const raw = captureMeshData(mesh, rgb);
          if (raw) {
            pendingParts.push({
              raw,
              transforms,
              kind: inferKind(fileName, mesh.name, options?.kind),
            });
          }
          if (mesh.material) materials.add(mesh.material);
          toDispose.push(mesh);
        }
        for (const m of toDispose) {
          if (!m.isDisposed()) m.dispose(false, false);
        }
        for (const mat of materials) {
          if (mat.getScene() && mat.getScene().materials.indexOf(mat) >= 0) {
            mat.dispose(false, true);
          }
        }
        // Dispose non-mesh transform nodes left by the glTF import.
        for (const item of meshes) {
          if (!(item instanceof Mesh) && item && typeof (item as AbstractMesh).dispose === 'function') {
            if (!item.isDisposed()) item.dispose();
          }
        }
        for (const part of pendingParts) {
          mgrNow.registerTemplate(part.raw, part.kind, 'nature', null, part.transforms);
        }
      } catch (err) {
        console.error(`Failed to prepare vegetation GLB ${fileName}:`, err);
      } finally {
        mgrNow.addPending(-1);
        mgrNow.scheduleFinalize();
      }
    })
    .catch((err) => {
      if (!scene.isDisposed) {
        console.error(`Failed to load ${fileName} from Blender:`, err);
      }
      mgr.addPending(-1);
      mgr.scheduleFinalize();
    });
}

export function queueVegTemplate(
  scene: Scene,
  worldParent: TransformNode,
  mesh: Mesh,
  transforms: VegTransform[],
  options: {
    kind: VegKind;
    group?: 'nature' | 'grass';
    /** Optional shared material for the grass group (kept alive by caller). */
    material?: Material;
    /** Disposes template mesh (default) and its material unless material is provided/kept. */
    keepMaterial?: boolean;
  },
): void {
  const mgr = getOrCreateManager(scene);
  mgr.setWorldParent(worldParent);
  const group = options.group ?? (options.kind === 'grass' ? 'grass' : 'nature');
  const rgb = materialAlbedo(mesh.material);
  const raw = captureMeshData(mesh, rgb);
  if (raw && transforms.length > 0) {
    mgr.registerTemplate(raw, options.kind, group, options.material ?? null, transforms);
  }
  const templateMat = mesh.material;
  mesh.dispose(false, false);
  if (templateMat && !options.material && !options.keepMaterial) {
    templateMat.dispose(false, true);
  }
  mgr.scheduleFinalize();
}
