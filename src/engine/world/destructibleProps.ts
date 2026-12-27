import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Material,
  PBRMaterial,
  Quaternion,
  Scene,
  SubMesh,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import { groundHeightAt } from './mapLayout';

export type DestructiblePropKind =
  | 'lamp'
  | 'bollard'
  | 'delineator'
  | 'flag'
  | 'chevron'
  | 'distBoard';

export interface DestructibleVehicleCollider {
  id: number; // -1 for player, >= 0 for NPCs
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  yaw: number;
  speed: number;
  vx: number;
  vz: number;
}

export interface PropImpactInfo {
  vehicleId: number;
  kind: DestructiblePropKind;
  speedFactor: number;
  flatLossMs: number;
  lateralOffsetNorm: number;
  joltStrength: number;
  impactSpeedMs: number;
}

interface PropRecord {
  id: number;
  kind: DestructiblePropKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  instanceIndex: number;
  color?: [number, number, number];
  node?: TransformNode;
  boardMat?: Material;
  chevronDir?: 'left' | 'right';
  panelInstanceIndex?: number;
  broken: boolean;
  origMatrix: Matrix;
}

type DebrisPieceKind =
  | 'lampPole'
  | 'lampBulb'
  | 'bollardPost'
  | 'bollardCap'
  | 'delinPost'
  | 'delinRef'
  | 'flagPole'
  | 'flagBannerRed'
  | 'flagBannerOrange'
  | 'flagBannerWhite'
  | 'chevPost'
  | 'chevPanelLeft'
  | 'chevPanelRight'
  | 'distPost'
  | 'distBoard';

interface ActiveDebris {
  kind: DebrisPieceKind;
  mesh: Mesh;
  pos: Vector3;
  vel: Vector3;
  quat: Quaternion;
  angVel: Vector3;
  halfLen: number;
  radius: number;
  restitution: number;
  age: number;
  maxAge: number;
  settled: boolean;
  localAxis: 'y' | 'z';
  clatterPlayed: boolean;
  flickerBulb?: boolean;
}

interface SparkParticle {
  active: boolean;
  pos: Vector3;
  vel: Vector3;
  rot: Vector3;
  angVel: Vector3;
  scale: Vector3;
  color: [number, number, number];
  age: number;
  maxAge: number;
  gravity: number;
}

const CELL_SIZE = 16;
const GRAVITY = -11.2;
const MAX_PIECES_PER_KIND = 14;
const MAX_DEBRIS_TOTAL = 72;
const MAX_SPARKS = 96;
const ZERO_MATRIX = Matrix.Scaling(0, 0, 0);

const _tmpVec = new Vector3();
const _tmpAxis = new Vector3();
const _tmpMat = new Matrix();
const _tmpQuat = new Quaternion();
const _tmpScale = new Vector3(1, 1, 1);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hashCell(cx: number, cz: number): number {
  return ((cx + 2048) << 12) ^ (cz + 2048);
}

function sampleGroundNormal(x: number, z: number, out: Vector3): Vector3 {
  const eps = 0.35;
  const hL = groundHeightAt(x - eps, z);
  const hR = groundHeightAt(x + eps, z);
  const hD = groundHeightAt(x, z - eps);
  const hU = groundHeightAt(x, z + eps);
  out.set(hL - hR, 2 * eps, hD - hU).normalize();
  return out;
}

function createZeroMatrixArray(count: number): Float32Array {
  const arr = new Float32Array(count * 16);
  for (let i = 0; i < count; i++) {
    ZERO_MATRIX.copyToArray(arr, i * 16);
  }
  return arr;
}

export class DestructibleWorldManager {
  private scene: Scene;
  private root: TransformNode;
  private props: PropRecord[] = [];
  private grid = new Map<number, number[]>();

  // Thin-instanced source meshes
  private lampPoleMesh: Mesh | null = null;
  private lampBulbMesh: Mesh | null = null;
  private lampStumpMesh: Mesh | null = null;
  private lampStumpData: Float32Array | null = null;

  private bollardMesh: Mesh | null = null;
  private bollardCapMesh: Mesh | null = null;
  private bollardStumpMesh: Mesh | null = null;
  private bollardStumpData: Float32Array | null = null;

  private delinPostMesh: Mesh | null = null;
  private delinRefMesh: Mesh | null = null;

  private flagPoleMesh: Mesh | null = null;
  private flagBannerMesh: Mesh | null = null;

  private chevPostMesh: Mesh | null = null;
  private chevPanelLeftMesh: Mesh | null = null;
  private chevPanelRightMesh: Mesh | null = null;

  // Templates & active debris pool
  private templates = new Map<DebrisPieceKind, Mesh>();
  private debrisPool = new Map<DebrisPieceKind, ActiveDebris[]>();
  private allActiveDebris: ActiveDebris[] = [];
  private readonly impactsBuf: PropImpactInfo[] = [];
  private lampBulbCenter = new Vector3(0, 6.16, 0);
  private lampPoleComY = 2.85;
  private lampBulbMat: Material | null = null;
  private onLampBrokenChange: ((instanceIndex: number, broken: boolean) => void) | null = null;

  public setLampBrokenListener(cb: ((instanceIndex: number, broken: boolean) => void) | null) {
    this.onLampBrokenChange = cb;
  }

  // Shared spark/shard particle thin-instance system (1 draw call)
  private sparkMesh: Mesh;
  private sparks: SparkParticle[] = [];
  private sparkMatrices = new Float32Array(MAX_SPARKS * 16);
  private sparkColors = new Float32Array(MAX_SPARKS * 4);
  private sparkNextIdx = 0;
  private activeSparkCount = 0;

  // Skip re-testing stationary vehicles against intact props while nothing was restored
  private propRestoreEpoch = 0;
  private vehicleCheckCache = new WeakMap<
    DestructibleVehicleCollider,
    { x: number; z: number; prevX: number; prevZ: number; yaw: number; epoch: number }
  >();

  // Shared broken-stump & debris materials
  private stumpMetalMat: PBRMaterial;
  private burntBulbMat: PBRMaterial;

  constructor(scene: Scene, worldRoot: TransformNode) {
    this.scene = scene;
    this.root = new TransformNode('DestructiblePropsRoot', scene);
    this.root.parent = worldRoot;

    this.stumpMetalMat = new PBRMaterial('destructStumpMat', scene);
    this.stumpMetalMat.albedoColor = Color3.FromHexString('#404958').toLinearSpace();
    this.stumpMetalMat.roughness = 0.52;
    this.stumpMetalMat.metallic = 0.65;
    this.stumpMetalMat.maxSimultaneousLights = 4;

    this.burntBulbMat = new PBRMaterial('destructBurntBulbMat', scene);
    this.burntBulbMat.albedoColor = Color3.FromHexString('#524830').toLinearSpace();
    this.burntBulbMat.emissiveColor = Color3.FromHexString('#553311').toLinearSpace();
    this.burntBulbMat.emissiveIntensity = 0.15;
    this.burntBulbMat.roughness = 0.4;
    this.burntBulbMat.metallic = 0.1;
    this.burntBulbMat.maxSimultaneousLights = 4;

    // Initialize spark/fragment thin-instance box mesh
    this.sparkMesh = MeshBuilder.CreateBox('destructSparks', { width: 0.12, height: 0.06, depth: 0.18 }, scene);
    this.sparkMesh.parent = this.root;
    this.sparkMesh.isPickable = false;
    const sparkMat = new PBRMaterial('destructSparkMat', scene);
    sparkMat.albedoColor = Color3.White();
    sparkMat.emissiveColor = Color3.FromHexString('#ff9d2e').toLinearSpace();
    sparkMat.emissiveIntensity = 1.65;
    sparkMat.roughness = 0.35;
    sparkMat.metallic = 0.2;
    sparkMat.maxSimultaneousLights = 4;
    this.sparkMesh.material = sparkMat;

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false,
        pos: new Vector3(),
        vel: new Vector3(),
        rot: new Vector3(),
        angVel: new Vector3(),
        scale: new Vector3(0, 0, 0),
        color: [1, 0.7, 0.2],
        age: 0,
        maxAge: 0.8,
        gravity: -12,
      });
      ZERO_MATRIX.copyToArray(this.sparkMatrices, i * 16);
      this.sparkColors[i * 4] = 1;
      this.sparkColors[i * 4 + 1] = 0.7;
      this.sparkColors[i * 4 + 2] = 0.2;
      this.sparkColors[i * 4 + 3] = 1;
    }
    this.sparkMesh.thinInstanceSetBuffer('matrix', this.sparkMatrices, 16, false);
    this.sparkMesh.thinInstanceSetBuffer('color', this.sparkColors, 4, false);
    this.sparkMesh.alwaysSelectAsActiveMesh = true;
    this.sparkMesh.isVisible = false;
  }

  private addPropToGrid(propIdx: number, x: number, z: number) {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const key = hashCell(cx, cz);
    let bucket = this.grid.get(key);
    if (!bucket) {
      bucket = [];
      this.grid.set(key, bucket);
    }
    bucket.push(propIdx);
  }

  public registerProp(opts: {
    kind: DestructiblePropKind;
    x: number;
    y: number;
    z: number;
    yaw: number;
    instanceIndex: number;
    color?: [number, number, number];
    node?: TransformNode;
    boardMat?: Material;
    chevronDir?: 'left' | 'right';
    panelInstanceIndex?: number;
  }) {
    const radius =
      opts.kind === 'lamp'
        ? 0.42
        : opts.kind === 'distBoard'
          ? 0.46
          : opts.kind === 'chevron'
            ? 0.42
            : opts.kind === 'flag'
              ? 0.32
              : opts.kind === 'bollard'
                ? 0.26
                : 0.22;

    const q = Quaternion.RotationYawPitchRoll(opts.yaw, 0, 0);
    const origMatrix = Matrix.Compose(new Vector3(1, 1, 1), q, new Vector3(opts.x, opts.y, opts.z));

    const idx = this.props.length;
    this.props.push({
      id: idx,
      kind: opts.kind,
      x: opts.x,
      y: opts.y,
      z: opts.z,
      yaw: opts.yaw,
      radius,
      instanceIndex: opts.instanceIndex,
      color: opts.color,
      node: opts.node,
      boardMat: opts.boardMat,
      chevronDir: opts.chevronDir,
      panelInstanceIndex: opts.panelInstanceIndex,
      broken: false,
      origMatrix,
    });
    this.addPropToGrid(idx, opts.x, opts.z);
  }

  /**
   * Builds sliced falling pole + sheared base stump templates from baked street_light.glb meshes
   * BEFORE thin instances are attached.
   */
  public registerLampTemplates(poleMesh: Mesh, bulbMesh: Mesh | null, totalLampCount: number) {
    // 1. Build sheared lamp base stump thin-instance mesh (shows at break site)
    const stumpBase = MeshBuilder.CreateCylinder(
      'lampStumpBase',
      { diameterTop: 0.26, diameterBottom: 0.46, height: 0.24, tessellation: 6 },
      this.scene,
    );
    stumpBase.bakeTransformIntoVertices(Matrix.Translation(0, 0.12, 0));
    const stumpJagged = MeshBuilder.CreateCylinder(
      'lampStumpJagged',
      { diameterTop: 0.18, diameterBottom: 0.24, height: 0.22, tessellation: 6 },
      this.scene,
    );
    stumpJagged.bakeTransformIntoVertices(Matrix.RotationZ(0.24));
    stumpJagged.bakeTransformIntoVertices(Matrix.Translation(0.02, 0.28, 0));
    const mergedStump = Mesh.MergeMeshes([stumpBase, stumpJagged], true, true, undefined, false, false);
    if (mergedStump) {
      mergedStump.name = 'lampBrokenStumps';
      mergedStump.parent = this.root;
      mergedStump.material = this.stumpMetalMat;
      mergedStump.isPickable = false;
      this.lampStumpData = createZeroMatrixArray(totalLampCount);
      mergedStump.thinInstanceSetBuffer('matrix', this.lampStumpData, 16, false);
      mergedStump.alwaysSelectAsActiveMesh = true;
      mergedStump.isVisible = false;
      this.lampStumpMesh = mergedStump;
    }

    // 2. Build flying pole template from poleMesh with base plate triangles (maxY <= 0.25) removed
    const pos = poleMesh.getVerticesData(VertexBuffer.PositionKind);
    const norm = poleMesh.getVerticesData(VertexBuffer.NormalKind);
    const uv = poleMesh.getVerticesData(VertexBuffer.UVKind);
    const indices = poleMesh.getIndices();

    if (pos && indices) {
      const keptIndices: number[] = [];
      const newSubMeshes: Array<{ matIdx: number; start: number; count: number }> = [];
      const subMeshes =
        poleMesh.subMeshes && poleMesh.subMeshes.length > 0
          ? poleMesh.subMeshes
          : [new SubMesh(0, 0, pos.length / 3, 0, indices.length, poleMesh)];

      let minY = Infinity;
      let maxY = -Infinity;

      for (const sm of subMeshes) {
        const startOut = keptIndices.length;
        const end = sm.indexStart + sm.indexCount;
        for (let k = sm.indexStart; k < end; k += 3) {
          const i0 = indices[k];
          const i1 = indices[k + 1];
          const i2 = indices[k + 2];
          const y0 = pos[i0 * 3 + 1];
          const y1 = pos[i1 * 3 + 1];
          const y2 = pos[i2 * 3 + 1];
          const triMaxY = Math.max(y0, y1, y2);
          if (triMaxY > 0.25) {
            keptIndices.push(i0, i1, i2);
            minY = Math.min(minY, y0, y1, y2);
            maxY = Math.max(maxY, triMaxY);
          }
        }
        const countOut = keptIndices.length - startOut;
        if (countOut > 0) {
          newSubMeshes.push({ matIdx: sm.materialIndex, start: startOut, count: countOut });
        }
      }

      if (keptIndices.length > 0) {
        const comY = Number.isFinite(minY) && Number.isFinite(maxY) ? minY + (maxY - minY) * 0.44 : 2.85;
        this.lampPoleComY = comY;

        const shiftedPos = new Float32Array(pos.length);
        for (let i = 0; i < pos.length; i += 3) {
          shiftedPos[i] = pos[i];
          shiftedPos[i + 1] = pos[i + 1] - comY;
          shiftedPos[i + 2] = pos[i + 2];
        }

        const poleTpl = new Mesh('lampPoleDebrisTpl', this.scene);
        const vd = new VertexData();
        vd.positions = shiftedPos;
        if (norm) vd.normals = norm;
        if (uv) vd.uvs = uv;
        vd.indices = keptIndices;
        vd.applyToMesh(poleTpl, false);

        poleTpl.material = poleMesh.material;
        poleTpl.subMeshes = [];
        const totalVerts = shiftedPos.length / 3;
        for (const nsm of newSubMeshes) {
          new SubMesh(nsm.matIdx, 0, totalVerts, nsm.start, nsm.count, poleTpl);
        }
        poleTpl.parent = this.root;
        poleTpl.setEnabled(false);
        this.templates.set('lampPole', poleTpl);
      }
    }

    // 3. Build detached lamp bulb template centered on its geometric centroid
    if (bulbMesh) {
      const bPos = bulbMesh.getVerticesData(VertexBuffer.PositionKind);
      const bNorm = bulbMesh.getVerticesData(VertexBuffer.NormalKind);
      const bUv = bulbMesh.getVerticesData(VertexBuffer.UVKind);
      const bIdx = bulbMesh.getIndices();
      if (bPos && bIdx && bPos.length >= 3) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < bPos.length; i += 3) {
          minX = Math.min(minX, bPos[i]);
          maxX = Math.max(maxX, bPos[i]);
          minY = Math.min(minY, bPos[i + 1]);
          maxY = Math.max(maxY, bPos[i + 1]);
          minZ = Math.min(minZ, bPos[i + 2]);
          maxZ = Math.max(maxZ, bPos[i + 2]);
        }
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        this.lampBulbCenter.set(cx, cy, cz);

        const centeredPos = new Float32Array(bPos.length);
        for (let i = 0; i < bPos.length; i += 3) {
          centeredPos[i] = bPos[i] - cx;
          centeredPos[i + 1] = bPos[i + 1] - cy;
          centeredPos[i + 2] = bPos[i + 2] - cz;
        }
        const bulbTpl = new Mesh('lampBulbDebrisTpl', this.scene);
        const vd = new VertexData();
        vd.positions = centeredPos;
        if (bNorm) vd.normals = bNorm;
        if (bUv) vd.uvs = bUv;
        vd.indices = bIdx;
        vd.applyToMesh(bulbTpl, false);
        this.lampBulbMat = bulbMesh.material;
        bulbTpl.material = bulbMesh.material;
        bulbTpl.parent = this.root;
        bulbTpl.setEnabled(false);
        this.templates.set('lampBulb', bulbTpl);
      }
    }
  }

  public bindLampMeshes(poleMesh: Mesh | null, bulbMesh: Mesh | null) {
    this.lampPoleMesh = poleMesh;
    this.lampBulbMesh = bulbMesh;
    // Sync any lamps broken before async GLB finished loading
    for (const p of this.props) {
      if (p.kind === 'lamp' && p.broken) {
        this.lampPoleMesh?.thinInstanceSetMatrixAt(p.instanceIndex, ZERO_MATRIX, false);
        this.lampBulbMesh?.thinInstanceSetMatrixAt(p.instanceIndex, ZERO_MATRIX, false);
      }
    }
    this.lampPoleMesh?.thinInstanceBufferUpdated('matrix');
    this.lampBulbMesh?.thinInstanceBufferUpdated('matrix');
  }

  public bindBollardMeshes(bolMesh: Mesh, bolCapMesh: Mesh, bolMat: Material, capMat: Material, count: number) {
    this.bollardMesh = bolMesh;
    this.bollardCapMesh = bolCapMesh;

    // Broken base flange stump for bollards
    const stump = MeshBuilder.CreateCylinder(
      'bollardBrokenStumps',
      { diameterTop: 0.16, diameterBottom: 0.22, height: 0.10, tessellation: 6 },
      this.scene,
    );
    stump.bakeTransformIntoVertices(Matrix.Translation(0, 0.05, 0));
    stump.parent = this.root;
    stump.material = bolMat;
    stump.isPickable = false;
    this.bollardStumpData = createZeroMatrixArray(count);
    stump.thinInstanceSetBuffer('matrix', this.bollardStumpData, 16, false);
    stump.alwaysSelectAsActiveMesh = true;
    stump.isVisible = false;
    this.bollardStumpMesh = stump;

    // Debris templates centered on origin
    const postTpl = MeshBuilder.CreateCylinder(
      'bolPostDebrisTpl',
      { diameterTop: 0.14, diameterBottom: 0.18, height: 0.85, tessellation: 6 },
      this.scene,
    );
    postTpl.material = bolMat;
    postTpl.parent = this.root;
    postTpl.setEnabled(false);
    this.templates.set('bollardPost', postTpl);

    const capTpl = MeshBuilder.CreateCylinder(
      'bolCapDebrisTpl',
      { diameter: 0.15, height: 0.16, tessellation: 6 },
      this.scene,
    );
    capTpl.material = capMat;
    capTpl.parent = this.root;
    capTpl.setEnabled(false);
    this.templates.set('bollardCap', capTpl);
  }

  public bindDelineatorMeshes(postMesh: Mesh, refMesh: Mesh, postMat: Material, refMat: Material) {
    this.delinPostMesh = postMesh;
    this.delinRefMesh = refMesh;

    const postTpl = MeshBuilder.CreateCylinder(
      'delinPostDebrisTpl',
      { diameter: 0.08, height: 1.05, tessellation: 6 },
      this.scene,
    );
    postTpl.material = postMat;
    postTpl.parent = this.root;
    postTpl.setEnabled(false);
    this.templates.set('delinPost', postTpl);

    const refTpl = MeshBuilder.CreateCylinder(
      'delinRefDebrisTpl',
      { diameter: 0.086, height: 0.18, tessellation: 6 },
      this.scene,
    );
    refTpl.material = refMat;
    refTpl.parent = this.root;
    refTpl.setEnabled(false);
    this.templates.set('delinRef', refTpl);
  }

  public bindFlagMeshes(poleMesh: Mesh, bannerMesh: Mesh, poleMat: Material) {
    this.flagPoleMesh = poleMesh;
    this.flagBannerMesh = bannerMesh;

    const poleTpl = MeshBuilder.CreateCylinder(
      'flagPoleDebrisTpl',
      { diameterTop: 0.07, diameterBottom: 0.10, height: 5.0, tessellation: 6 },
      this.scene,
    );
    poleTpl.material = poleMat;
    poleTpl.parent = this.root;
    poleTpl.setEnabled(false);
    this.templates.set('flagPole', poleTpl);

    const mkBannerTpl = (key: DebrisPieceKind, hex: string) => {
      const m = new PBRMaterial(`${key}_mat`, this.scene);
      m.albedoColor = Color3.FromHexString(hex).toLinearSpace();
      m.roughness = 0.55;
      m.metallic = 0.02;
      m.maxSimultaneousLights = 4;
      const tpl = MeshBuilder.CreateBox(`${key}_tpl`, { width: 0.04, height: 2.5, depth: 0.78 }, this.scene);
      tpl.material = m;
      tpl.parent = this.root;
      tpl.setEnabled(false);
      this.templates.set(key, tpl);
    };
    mkBannerTpl('flagBannerRed', '#c71f1f');
    mkBannerTpl('flagBannerOrange', '#ea7a0a');
    mkBannerTpl('flagBannerWhite', '#ebeff5');
  }

  public bindChevronMeshes(
    postMesh: Mesh,
    leftPanelMesh: Mesh,
    rightPanelMesh: Mesh,
    postMat: Material,
    leftPanelMat: Material,
    rightPanelMat: Material,
  ) {
    this.chevPostMesh = postMesh;
    this.chevPanelLeftMesh = leftPanelMesh;
    this.chevPanelRightMesh = rightPanelMesh;

    const postTpl = MeshBuilder.CreateCylinder(
      'chevPostDebrisTpl',
      { diameterTop: 0.10, diameterBottom: 0.13, height: 2.4, tessellation: 6 },
      this.scene,
    );
    postTpl.material = postMat;
    postTpl.parent = this.root;
    postTpl.setEnabled(false);
    this.templates.set('chevPost', postTpl);

    const leftTpl = MeshBuilder.CreateBox(
      'chevPanelLeftDebrisTpl',
      { width: 1.56, height: 1.16, depth: 0.08 },
      this.scene,
    );
    leftTpl.material = leftPanelMat;
    leftTpl.parent = this.root;
    leftTpl.setEnabled(false);
    this.templates.set('chevPanelLeft', leftTpl);

    const rightTpl = MeshBuilder.CreateBox(
      'chevPanelRightDebrisTpl',
      { width: 1.56, height: 1.16, depth: 0.08 },
      this.scene,
    );
    rightTpl.material = rightPanelMat;
    rightTpl.parent = this.root;
    rightTpl.setEnabled(false);
    this.templates.set('chevPanelRight', rightTpl);
  }

  public registerDistPostTemplate(postMat: Material) {
    if (this.templates.has('distPost')) return;
    const postTpl = MeshBuilder.CreateCylinder(
      'distPostDebrisTpl',
      { diameterTop: 0.10, diameterBottom: 0.12, height: 2.4, tessellation: 6 },
      this.scene,
    );
    postTpl.material = postMat;
    postTpl.parent = this.root;
    postTpl.setEnabled(false);
    this.templates.set('distPost', postTpl);
  }

  private acquireDebrisMesh(kind: DebrisPieceKind, customMat?: Material): Mesh | null {
    let list = this.debrisPool.get(kind);
    if (!list) {
      list = [];
      this.debrisPool.set(kind, list);
    }

    // Reuse an expired/settled or inactive mesh from pool if available
    let recycled: ActiveDebris | undefined = list.find((d) => !d.mesh.isEnabled());
    if (!recycled && list.length >= MAX_PIECES_PER_KIND) {
      recycled = list.reduce((oldest, cur) => (cur.age > oldest.age ? cur : oldest), list[0]);
    }
    if (recycled) {
      recycled.mesh.setEnabled(true);
      if (customMat) recycled.mesh.material = customMat;
      return recycled.mesh;
    }

    let mesh: Mesh | null = null;
    if (kind === 'distBoard') {
      mesh = MeshBuilder.CreateBox(`debris_distBoard_${list.length}`, { width: 0.95, height: 1.3, depth: 0.08 }, this.scene);
      if (customMat) mesh.material = customMat;
      mesh.parent = this.root;
    } else {
      const tpl = this.templates.get(kind);
      if (!tpl) return null;
      mesh = tpl.clone(`debris_${kind}_${list.length}`, this.root, true);
      if (mesh && customMat) {
        mesh.material = customMat;
      }
    }
    if (mesh) {
      if (typeof mesh.disableEdgesRendering === 'function') {
        mesh.disableEdgesRendering();
      }
      try {
        mesh.convertToFlatShadedMesh();
      } catch {
        // ignore
      }
      if (mesh.material && 'wireframe' in mesh.material) {
        (mesh.material as { wireframe: boolean }).wireframe = false;
      }
    }
    return mesh;
  }

  private spawnDebrisPiece(opts: {
    kind: DebrisPieceKind;
    pos: Vector3;
    vel: Vector3;
    quat: Quaternion;
    angVel: Vector3;
    halfLen: number;
    radius: number;
    restitution: number;
    maxAge: number;
    localAxis?: 'y' | 'z';
    customMat?: Material;
    flickerBulb?: boolean;
  }) {
    // Enforce global active debris cap by retiring oldest settled piece
    if (this.allActiveDebris.length >= MAX_DEBRIS_TOTAL) {
      const oldest = this.allActiveDebris.shift();
      if (oldest) {
        oldest.mesh.setEnabled(false);
      }
    }

    const mesh = this.acquireDebrisMesh(opts.kind, opts.customMat);
    if (!mesh) return;

    // If re-using an existing entry in pool, update it in place; otherwise push new
    let list = this.debrisPool.get(opts.kind)!;
    let entry = list.find((d) => d.mesh === mesh);
    if (!entry) {
      entry = {
        kind: opts.kind,
        mesh,
        pos: opts.pos.clone(),
        vel: opts.vel.clone(),
        quat: opts.quat.clone(),
        angVel: opts.angVel.clone(),
        halfLen: opts.halfLen,
        radius: opts.radius,
        restitution: opts.restitution,
        age: 0,
        maxAge: opts.maxAge,
        settled: false,
        localAxis: opts.localAxis ?? 'y',
        clatterPlayed: false,
        flickerBulb: opts.flickerBulb,
      };
      list.push(entry);
    } else {
      entry.pos.copyFrom(opts.pos);
      entry.vel.copyFrom(opts.vel);
      entry.quat.copyFrom(opts.quat);
      entry.angVel.copyFrom(opts.angVel);
      entry.halfLen = opts.halfLen;
      entry.radius = opts.radius;
      entry.restitution = opts.restitution;
      entry.age = 0;
      entry.maxAge = opts.maxAge;
      entry.settled = false;
      entry.localAxis = opts.localAxis ?? 'y';
      entry.clatterPlayed = false;
      entry.flickerBulb = opts.flickerBulb;
    }

    if (!this.allActiveDebris.includes(entry)) {
      this.allActiveDebris.push(entry);
    }

    mesh.position.copyFrom(entry.pos);
    if (!mesh.rotationQuaternion) {
      mesh.rotationQuaternion = entry.quat.clone();
    } else {
      mesh.rotationQuaternion.copyFrom(entry.quat);
    }
    mesh.scaling.set(1, 1, 1);
    mesh.setEnabled(true);
  }

  private spawnSparkBurst(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    carSpeed: number,
    count: number,
    mode: 'sparks' | 'wood' | 'plastic',
  ) {
    const finalCount = mode === 'sparks' ? Math.max(1, Math.round(count * 0.3)) : count;
    for (let i = 0; i < finalCount; i++) {
      const s = this.sparks[this.sparkNextIdx];
      this.sparkNextIdx = (this.sparkNextIdx + 1) % MAX_SPARKS;

      const spreadYaw = (Math.random() - 0.5) * 1.9;
      const cs = Math.cos(spreadYaw);
      const sn = Math.sin(spreadYaw);
      const vxDir = dirX * cs - dirZ * sn;
      const vzDir = dirX * sn + dirZ * cs;
      const horizSpd = 2.5 + carSpeed * (0.28 + Math.random() * 0.55) + Math.random() * 4.5;

      if (!s.active) this.activeSparkCount++;
      s.active = true;
      if (!this.sparkMesh.isVisible) this.sparkMesh.isVisible = true;
      s.pos.set(x + (Math.random() - 0.5) * 0.25, y + 0.15 + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.25);
      s.vel.set(vxDir * horizSpd, 2.2 + Math.random() * 5.8, vzDir * horizSpd);
      s.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      s.angVel.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
      s.age = 0;
      s.maxAge = mode === 'sparks' ? 0.55 + Math.random() * 0.45 : 0.9 + Math.random() * 0.6;
      s.gravity = mode === 'sparks' ? -14.0 : -11.5;

      if (mode === 'sparks') {
        s.scale.set(0.55, 0.55, 1.35);
        s.color = i % 3 === 0 ? [1.0, 0.92, 0.45] : [1.0, 0.55, 0.12];
      } else if (mode === 'plastic') {
        s.scale.set(0.8, 0.6, 0.8);
        s.color = i % 2 === 0 ? [0.95, 0.72, 0.12] : [0.85, 0.88, 0.92];
      } else {
        s.scale.set(0.9, 0.7, 1.1);
        s.color = [0.22, 0.25, 0.30];
      }
    }
  }

  private breakProp(prop: PropRecord, v: DestructibleVehicleCollider, latOffsetNorm: number) {
    prop.broken = true;
    const absSpd = Math.max(2.5, Math.abs(v.speed));
    const dirX = absSpd > 0.5 ? v.vx / Math.max(0.5, Math.hypot(v.vx, v.vz)) : Math.sin(v.yaw);
    const dirZ = absSpd > 0.5 ? v.vz / Math.max(0.5, Math.hypot(v.vx, v.vz)) : Math.cos(v.yaw);
    const rightX = Math.cos(v.yaw);
    const rightZ = -Math.sin(v.yaw);

    // Kick outward laterally so tall poles vault clear of the hood instead of clipping through glass
    const sideBias = Math.abs(latOffsetNorm) > 0.12 ? Math.sign(latOffsetNorm) : latOffsetNorm >= 0 ? 1 : -1;
    const latKick = sideBias * (1.8 + absSpd * 0.16);
    const fwdMult = prop.kind === 'lamp' ? 1.08 : prop.kind === 'delineator' ? 1.18 : 1.05;
    const launchVx = dirX * absSpd * fwdMult + rightX * latKick + (Math.random() - 0.5) * 1.4;
    const launchVz = dirZ * absSpd * fwdMult + rightZ * latKick + (Math.random() - 0.5) * 1.4;
    const baseQuat = Quaternion.RotationYawPitchRoll(prop.yaw, 0, 0);

    // Spin axis perpendicular to velocity (pitching away from car) + roll
    const pitchAxisX = -dirZ;
    const pitchAxisZ = dirX;

    if (prop.kind === 'lamp') {
      this.lampPoleMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);
      this.lampBulbMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);
      if (this.lampStumpMesh) {
        this.lampStumpMesh.thinInstanceSetMatrixAt(prop.instanceIndex, prop.origMatrix, true);
        if (!this.lampStumpMesh.isVisible) this.lampStumpMesh.isVisible = true;
      }
      this.onLampBrokenChange?.(prop.instanceIndex, true);

      const spinRate = 3.6 + Math.min(5.5, absSpd * 0.12);
      this.spawnDebrisPiece({
        kind: 'lampPole',
        pos: new Vector3(prop.x, prop.y + this.lampPoleComY, prop.z),
        vel: new Vector3(launchVx, 3.4 + Math.min(5.2, absSpd * 0.11), launchVz),
        quat: baseQuat,
        angVel: new Vector3(
          pitchAxisX * spinRate + (Math.random() - 0.5) * 2.2,
          (Math.random() - 0.5) * 2.5,
          pitchAxisZ * spinRate + (Math.random() - 0.5) * 2.2,
        ),
        halfLen: 2.95,
        radius: 0.16,
        restitution: 0.28,
        maxAge: 18,
      });

      const rotatedBulbOff = this.lampBulbCenter.clone();
      rotatedBulbOff.rotateByQuaternionToRef(baseQuat, rotatedBulbOff);
      this.spawnDebrisPiece({
        kind: 'lampBulb',
        pos: new Vector3(
          prop.x + rotatedBulbOff.x,
          prop.y + rotatedBulbOff.y,
          prop.z + rotatedBulbOff.z,
        ),
        vel: new Vector3(
          launchVx * 1.15 + (Math.random() - 0.5) * 3.0,
          4.8 + Math.min(6.4, absSpd * 0.14),
          launchVz * 1.15 + (Math.random() - 0.5) * 3.0,
        ),
        quat: baseQuat,
        angVel: new Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 14,
        ),
        halfLen: 0.25,
        radius: 0.14,
        restitution: 0.45,
        maxAge: 14,
        customMat: this.lampBulbMat ?? undefined,
        flickerBulb: true,
      });

      this.spawnSparkBurst(prop.x, prop.y + 0.35, prop.z, dirX, dirZ, absSpd, 14, 'sparks');
    } else if (prop.kind === 'bollard') {
      this.bollardMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);
      this.bollardCapMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);
      if (this.bollardStumpMesh) {
        this.bollardStumpMesh.thinInstanceSetMatrixAt(prop.instanceIndex, prop.origMatrix, true);
        if (!this.bollardStumpMesh.isVisible) this.bollardStumpMesh.isVisible = true;
      }

      const spinRate = 7.5 + Math.min(9.0, absSpd * 0.22);
      this.spawnDebrisPiece({
        kind: 'bollardPost',
        pos: new Vector3(prop.x, prop.y + 0.48, prop.z),
        vel: new Vector3(launchVx, 3.8 + Math.min(6.8, absSpd * 0.16), launchVz),
        quat: Quaternion.Identity(),
        angVel: new Vector3(
          pitchAxisX * spinRate + (Math.random() - 0.5) * 3.5,
          (Math.random() - 0.5) * 4.5,
          pitchAxisZ * spinRate + (Math.random() - 0.5) * 3.5,
        ),
        halfLen: 0.42,
        radius: 0.09,
        restitution: 0.38,
        maxAge: 14,
      });

      this.spawnDebrisPiece({
        kind: 'bollardCap',
        pos: new Vector3(prop.x, prop.y + 0.84, prop.z),
        vel: new Vector3(
          launchVx * 1.12 + (Math.random() - 0.5) * 2.5,
          5.0 + Math.min(7.5, absSpd * 0.18),
          launchVz * 1.12 + (Math.random() - 0.5) * 2.5,
        ),
        quat: Quaternion.Identity(),
        angVel: new Vector3(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
        ),
        halfLen: 0.08,
        radius: 0.08,
        restitution: 0.48,
        maxAge: 12,
      });

      this.spawnSparkBurst(prop.x, prop.y + 0.45, prop.z, dirX, dirZ, absSpd, 6, 'plastic');
    } else if (prop.kind === 'delineator') {
      this.delinPostMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);
      this.delinRefMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);

      const spinRate = 9.5 + Math.min(11.0, absSpd * 0.28);
      this.spawnDebrisPiece({
        kind: 'delinPost',
        pos: new Vector3(prop.x, prop.y + 0.55, prop.z),
        vel: new Vector3(launchVx * 1.08, 4.4 + Math.min(7.8, absSpd * 0.19), launchVz * 1.08),
        quat: Quaternion.Identity(),
        angVel: new Vector3(
          pitchAxisX * spinRate + (Math.random() - 0.5) * 5.0,
          (Math.random() - 0.5) * 6.0,
          pitchAxisZ * spinRate + (Math.random() - 0.5) * 5.0,
        ),
        halfLen: 0.52,
        radius: 0.045,
        restitution: 0.44,
        maxAge: 14,
      });

      this.spawnDebrisPiece({
        kind: 'delinRef',
        pos: new Vector3(prop.x, prop.y + 0.88, prop.z),
        vel: new Vector3(
          launchVx * 1.2 + (Math.random() - 0.5) * 2.8,
          5.2 + Math.min(8.2, absSpd * 0.2),
          launchVz * 1.2 + (Math.random() - 0.5) * 2.8,
        ),
        quat: Quaternion.Identity(),
        angVel: new Vector3(
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18,
        ),
        halfLen: 0.09,
        radius: 0.045,
        restitution: 0.5,
        maxAge: 12,
      });

      this.spawnSparkBurst(prop.x, prop.y + 0.5, prop.z, dirX, dirZ, absSpd, 5, 'plastic');
    } else if (prop.kind === 'flag') {
      this.flagPoleMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);
      this.flagBannerMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);

      const spinRate = 4.4 + Math.min(6.0, absSpd * 0.14);
      this.spawnDebrisPiece({
        kind: 'flagPole',
        pos: new Vector3(prop.x, prop.y + 2.5, prop.z),
        vel: new Vector3(launchVx, 3.6 + Math.min(5.5, absSpd * 0.12), launchVz),
        quat: baseQuat,
        angVel: new Vector3(
          pitchAxisX * spinRate,
          (Math.random() - 0.5) * 3.0,
          pitchAxisZ * spinRate,
        ),
        halfLen: 2.5,
        radius: 0.06,
        restitution: 0.34,
        maxAge: 16,
      });

      const bannerKind: DebrisPieceKind =
        prop.color && prop.color[0] > 0.85 && prop.color[1] < 0.65
          ? 'flagBannerOrange'
          : prop.color && prop.color[1] > 0.85
            ? 'flagBannerWhite'
            : 'flagBannerRed';
      const bannerOff = new Vector3(0, 3.85, 0.42);
      bannerOff.rotateByQuaternionToRef(baseQuat, bannerOff);
      this.spawnDebrisPiece({
        kind: bannerKind,
        pos: new Vector3(prop.x + bannerOff.x, prop.y + bannerOff.y, prop.z + bannerOff.z),
        vel: new Vector3(launchVx * 0.85, 4.4 + Math.min(6.0, absSpd * 0.13), launchVz * 0.85),
        quat: baseQuat,
        angVel: new Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 9),
        halfLen: 1.25,
        radius: 0.12,
        restitution: 0.25,
        maxAge: 14,
      });

      this.spawnSparkBurst(prop.x, prop.y + 0.4, prop.z, dirX, dirZ, absSpd, 7, 'wood');
    } else if (prop.kind === 'chevron') {
      this.chevPostMesh?.thinInstanceSetMatrixAt(prop.instanceIndex, ZERO_MATRIX, true);
      const panelIdx = prop.panelInstanceIndex ?? prop.instanceIndex;
      const isLeft = prop.chevronDir === 'left';
      if (isLeft) {
        this.chevPanelLeftMesh?.thinInstanceSetMatrixAt(panelIdx, ZERO_MATRIX, true);
      } else {
        this.chevPanelRightMesh?.thinInstanceSetMatrixAt(panelIdx, ZERO_MATRIX, true);
      }

      const spinRate = 5.5 + Math.min(7.5, absSpd * 0.16);
      this.spawnDebrisPiece({
        kind: 'chevPost',
        pos: new Vector3(prop.x, prop.y + 1.2, prop.z),
        vel: new Vector3(launchVx, 3.5 + Math.min(5.5, absSpd * 0.13), launchVz),
        quat: baseQuat,
        angVel: new Vector3(pitchAxisX * spinRate, (Math.random() - 0.5) * 4, pitchAxisZ * spinRate),
        halfLen: 1.2,
        radius: 0.08,
        restitution: 0.34,
        maxAge: 15,
      });

      this.spawnDebrisPiece({
        kind: isLeft ? 'chevPanelLeft' : 'chevPanelRight',
        pos: new Vector3(prop.x, prop.y + 2.05, prop.z),
        vel: new Vector3(launchVx * 1.1, 4.6 + Math.min(6.8, absSpd * 0.15), launchVz * 1.1),
        quat: baseQuat,
        angVel: new Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 12),
        halfLen: 0.58,
        radius: 0.12,
        restitution: 0.36,
        maxAge: 15,
      });

      this.spawnSparkBurst(prop.x, prop.y + 0.6, prop.z, dirX, dirZ, absSpd, 8, 'sparks');
    } else if (prop.kind === 'distBoard') {
      prop.node?.setEnabled(false);

      const spinRate = 5.2 + Math.min(7.0, absSpd * 0.15);
      this.spawnDebrisPiece({
        kind: 'distPost',
        pos: new Vector3(prop.x, prop.y + 1.2, prop.z),
        vel: new Vector3(launchVx, 3.4 + Math.min(5.4, absSpd * 0.13), launchVz),
        quat: baseQuat,
        angVel: new Vector3(pitchAxisX * spinRate, (Math.random() - 0.5) * 3.5, pitchAxisZ * spinRate),
        halfLen: 1.2,
        radius: 0.08,
        restitution: 0.34,
        maxAge: 16,
      });

      this.spawnDebrisPiece({
        kind: 'distBoard',
        pos: new Vector3(prop.x, prop.y + 2.1, prop.z),
        vel: new Vector3(launchVx * 1.12, 4.5 + Math.min(6.5, absSpd * 0.15), launchVz * 1.12),
        quat: baseQuat,
        angVel: new Vector3((Math.random() - 0.5) * 11, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 11),
        halfLen: 0.65,
        radius: 0.1,
        restitution: 0.36,
        maxAge: 16,
        customMat: prop.boardMat,
      });

      this.spawnSparkBurst(prop.x, prop.y + 0.5, prop.z, dirX, dirZ, absSpd, 7, 'wood');
    }
  }

  private getImpactProfile(kind: DestructiblePropKind): {
    speedFactor: number;
    flatLossMs: number;
    joltStrength: number;
  } {
    switch (kind) {
      case 'delineator':
        return { speedFactor: 0.965, flatLossMs: 0.55, joltStrength: 0.32 };
      case 'bollard':
        return { speedFactor: 0.94, flatLossMs: 0.95, joltStrength: 0.54 };
      case 'chevron':
        return { speedFactor: 0.92, flatLossMs: 1.3, joltStrength: 0.72 };
      case 'distBoard':
        return { speedFactor: 0.91, flatLossMs: 1.4, joltStrength: 0.78 };
      case 'flag':
        return { speedFactor: 0.895, flatLossMs: 1.65, joltStrength: 0.86 };
      case 'lamp':
        return { speedFactor: 0.84, flatLossMs: 2.5, joltStrength: 1.25 };
    }
  }

  private checkVehicleVsProps(
    v: DestructibleVehicleCollider,
    impacts: PropImpactInfo[],
  ) {
    const cached = this.vehicleCheckCache.get(v);
    if (cached) {
      if (
        cached.epoch === this.propRestoreEpoch &&
        cached.x === v.x &&
        cached.z === v.z &&
        cached.prevX === v.prevX &&
        cached.prevZ === v.prevZ &&
        cached.yaw === v.yaw
      ) {
        return;
      }
      cached.x = v.x;
      cached.z = v.z;
      cached.prevX = v.prevX;
      cached.prevZ = v.prevZ;
      cached.yaw = v.yaw;
      cached.epoch = this.propRestoreEpoch;
    } else {
      this.vehicleCheckCache.set(v, {
        x: v.x,
        z: v.z,
        prevX: v.prevX,
        prevZ: v.prevZ,
        yaw: v.yaw,
        epoch: this.propRestoreEpoch,
      });
    }
    const carHalfW = 1.06;
    const carHalfL = 2.44;
    const sinY = Math.sin(v.yaw);
    const cosY = Math.cos(v.yaw);
    // Vehicle forward = (sinY, cosY), vehicle right = (cosY, -sinY)
    const minCellX = Math.floor((Math.min(v.x, v.prevX) - 3.6) / CELL_SIZE);
    const maxCellX = Math.floor((Math.max(v.x, v.prevX) + 3.6) / CELL_SIZE);
    const minCellZ = Math.floor((Math.min(v.z, v.prevZ) - 3.6) / CELL_SIZE);
    const maxCellZ = Math.floor((Math.max(v.z, v.prevZ) + 3.6) / CELL_SIZE);

    const stepDist = Math.hypot(v.x - v.prevX, v.z - v.prevZ);
    const subSteps = stepDist > 1.4 ? Math.min(4, Math.ceil(stepDist / 1.1)) : 1;
    const vGroundY = groundHeightAt(v.x, v.z);

    for (let cx = minCellX; cx <= maxCellX; cx++) {
      for (let cz = minCellZ; cz <= maxCellZ; cz++) {
        const bucket = this.grid.get(hashCell(cx, cz));
        if (!bucket) continue;

        for (let b = 0; b < bucket.length; b++) {
          const prop = this.props[bucket[b]];
          if (prop.broken) continue;

          // Height sanity check (e.g., bridge vs ground below)
          if (Math.abs(prop.y - vGroundY) > 4.5) continue;
          let hit = false;
          let latNorm = 0;

          for (let s = 1; s <= subSteps; s++) {
            const f = s / subSteps;
            const sx = v.prevX + (v.x - v.prevX) * f;
            const sz = v.prevZ + (v.z - v.prevZ) * f;
            const dx = prop.x - sx;
            const dz = prop.z - sz;
            const localFwd = dx * sinY + dz * cosY;
            const localLat = dx * cosY - dz * sinY;

            if (
              Math.abs(localFwd) <= carHalfL + prop.radius &&
              Math.abs(localLat) <= carHalfW + prop.radius
            ) {
              hit = true;
              latNorm = clamp(localLat / carHalfW, -1, 1);
              break;
            }
          }

          if (hit) {
            this.breakProp(prop, v, latNorm);
            const prof = this.getImpactProfile(prop.kind);
            impacts.push({
              vehicleId: v.id,
              kind: prop.kind,
              speedFactor: prof.speedFactor,
              flatLossMs: prof.flatLossMs,
              lateralOffsetNorm: latNorm,
              joltStrength: prof.joltStrength,
              impactSpeedMs: Math.max(2, Math.abs(v.speed)),
            });
          }
        }
      }
    }
  }

  public step(
    dt: number,
    vehicles: DestructibleVehicleCollider[],
    onImpact?: (impact: PropImpactInfo) => void,
  ) {
    const safeDt = Math.min(dt, 0.05);

    // 1. Check intact props against all vehicles
    if (vehicles.length > 0) {
      this.impactsBuf.length = 0;
      for (let i = 0; i < vehicles.length; i++) {
        this.checkVehicleVsProps(vehicles[i], this.impactsBuf);
      }
      if (onImpact) {
        for (let i = 0; i < this.impactsBuf.length; i++) {
          onImpact(this.impactsBuf[i]);
        }
      }
    }

    // 2. Integrate active 6-DOF rigid-body debris pieces against groundHeightAt
    for (let i = this.allActiveDebris.length - 1; i >= 0; i--) {
      const d = this.allActiveDebris[i];
      d.age += safeDt;

      // Flicker/extinguish detached streetlight bulbs shortly after impact
      if (d.flickerBulb && d.age > 0.35 && d.mesh.material !== this.burntBulbMat) {
        d.mesh.material = this.burntBulbMat;
      }

      if (d.age >= d.maxAge) {
        d.mesh.setEnabled(false);
        this.allActiveDebris.splice(i, 1);
        continue;
      }

      if (!d.settled) {
        d.vel.y += GRAVITY * safeDt;
        d.pos.x += d.vel.x * safeDt;
        d.pos.y += d.vel.y * safeDt;
        d.pos.z += d.vel.z * safeDt;

        // Quaternion angular integration: q' = exp(0.5 * w * dt) * q
        const angMag = d.angVel.length();
        if (angMag > 0.001) {
          _tmpAxis.copyFrom(d.angVel).scaleInPlace(1 / angMag);
          Quaternion.RotationAxisToRef(_tmpAxis, angMag * safeDt, _tmpQuat);
          _tmpQuat.multiplyToRef(d.quat, d.quat);
          d.quat.normalize();
        }

        // Exact vertical half-extent from current orientation
        _tmpAxis.set(0, 1, 0).rotateByQuaternionToRef(d.quat, _tmpAxis);
        const absAxisY = Math.abs(_tmpAxis.y);
        const extentY =
          absAxisY * d.halfLen + Math.sqrt(Math.max(0, 1 - absAxisY * absAxisY)) * d.radius;
        const gy = groundHeightAt(d.pos.x, d.pos.z);

        if (d.pos.y - extentY < gy) {
          d.pos.y = gy + extentY;
          sampleGroundNormal(d.pos.x, d.pos.z, _tmpVec);

          if (d.vel.y < -0.75) {
            // Bounce off sloped ground
            const vn = Vector3.Dot(d.vel, _tmpVec);
            if (vn < 0) {
              d.vel.x -= (1 + d.restitution) * vn * _tmpVec.x;
              d.vel.y -= (1 + d.restitution) * vn * _tmpVec.y;
              d.vel.z -= (1 + d.restitution) * vn * _tmpVec.z;
            }
            d.vel.x *= 0.74;
            d.vel.z *= 0.74;
            d.angVel.scaleInPlace(0.62);

            // Torque forcing tilted poles to slap flat onto the ground
            if (absAxisY > 0.14) {
              // Cross(axis, up) tips the upper end downward
              const signY = _tmpAxis.y >= 0 ? 1 : -1;
              d.angVel.x += _tmpAxis.z * signY * 4.5;
              d.angVel.z -= _tmpAxis.x * signY * 4.5;
            }

            if (!d.clatterPlayed && d.kind === 'lampPole') {
              d.clatterPlayed = true;
              this.spawnSparkBurst(d.pos.x, gy + 0.15, d.pos.z, 0, 1, 4.0, 6, 'sparks');
            }
          } else {
            // Ground sliding & settling
            d.vel.y = 0;
            const slideDamp = Math.exp(-5.8 * safeDt);
            d.vel.x *= slideDamp;
            d.vel.z *= slideDamp;

            // Strong rotational gravity alignment when resting on ground
            const rotDamp = Math.exp(-7.5 * safeDt);
            d.angVel.scaleInPlace(rotDamp);
            if (absAxisY > 0.06) {
              const signY = _tmpAxis.y >= 0 ? 1 : -1;
              d.angVel.x += _tmpAxis.z * signY * 7.2 * safeDt * 10;
              d.angVel.z -= _tmpAxis.x * signY * 7.2 * safeDt * 10;
            }

            const horizSpd = Math.hypot(d.vel.x, d.vel.z);
            if (horizSpd < 0.12 && d.angVel.length() < 0.18 && absAxisY < 0.09) {
              d.settled = true;
              d.vel.set(0, 0, 0);
              d.angVel.set(0, 0, 0);
            }
          }
        }

        d.mesh.position.copyFrom(d.pos);
        if (d.mesh.rotationQuaternion) {
          d.mesh.rotationQuaternion.copyFrom(d.quat);
        }
      } else if (d.age > d.maxAge - 1.5) {
        // Gentle sink into ground during final 1.5s before recycling
        const sinkFrac = (d.age - (d.maxAge - 1.5)) / 1.5;
        const gy = groundHeightAt(d.pos.x, d.pos.z);
        d.mesh.position.y = d.pos.y - sinkFrac * (d.radius * 2.5 + 0.15);
        if (d.mesh.position.y < gy - 0.5) {
          d.mesh.scaling.setAll(Math.max(0.01, 1 - sinkFrac));
        }
      }
    }

    // 3. Update sparks & small fragments thin-instance buffer
    let sparksDirty = false;
    if (this.activeSparkCount > 0) {
      for (let i = 0; i < MAX_SPARKS; i++) {
        const s = this.sparks[i];
        if (!s.active) continue;
        sparksDirty = true;
        s.age += safeDt;
        if (s.age >= s.maxAge) {
          s.active = false;
          this.activeSparkCount = Math.max(0, this.activeSparkCount - 1);
          ZERO_MATRIX.copyToArray(this.sparkMatrices, i * 16);
          continue;
        }

        s.vel.y += s.gravity * safeDt;
        s.pos.x += s.vel.x * safeDt;
        s.pos.y += s.vel.y * safeDt;
        s.pos.z += s.vel.z * safeDt;
        s.rot.x += s.angVel.x * safeDt;
        s.rot.y += s.angVel.y * safeDt;
        s.rot.z += s.angVel.z * safeDt;

        const gy = groundHeightAt(s.pos.x, s.pos.z);
        if (s.pos.y < gy + 0.04) {
          s.pos.y = gy + 0.04;
          if (s.vel.y < -0.5) {
            s.vel.y = -s.vel.y * 0.42;
            s.vel.x *= 0.72;
            s.vel.z *= 0.72;
          } else {
            s.vel.y = 0;
            s.vel.x *= 0.85;
            s.vel.z *= 0.85;
          }
        }

        const fade = 1 - s.age / s.maxAge;
        _tmpScale.set(s.scale.x * fade, s.scale.y * fade, s.scale.z * fade);
        Quaternion.RotationYawPitchRollToRef(s.rot.y, s.rot.x, s.rot.z, _tmpQuat);
        Matrix.ComposeToRef(_tmpScale, _tmpQuat, s.pos, _tmpMat);
        _tmpMat.copyToArray(this.sparkMatrices, i * 16);

        this.sparkColors[i * 4] = s.color[0];
        this.sparkColors[i * 4 + 1] = s.color[1];
        this.sparkColors[i * 4 + 2] = s.color[2];
        this.sparkColors[i * 4 + 3] = 1;
      }
    }

    if (sparksDirty) {
      this.sparkMesh.thinInstanceBufferUpdated('matrix');
      this.sparkMesh.thinInstanceBufferUpdated('color');
      this.sparkMesh.isVisible = this.activeSparkCount > 0;
    }
  }

  public resetAll() {
    this.propRestoreEpoch++;
    let lampsDirty = false;
    let bollardsDirty = false;
    let delinDirty = false;
    let flagDirty = false;
    let chevDirty = false;

    for (const p of this.props) {
      if (!p.broken) continue;
      p.broken = false;

      if (p.kind === 'lamp') {
        this.lampPoleMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        this.lampBulbMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        this.lampStumpMesh?.thinInstanceSetMatrixAt(p.instanceIndex, ZERO_MATRIX, false);
        lampsDirty = true;
      } else if (p.kind === 'bollard') {
        this.bollardMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        this.bollardCapMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        this.bollardStumpMesh?.thinInstanceSetMatrixAt(p.instanceIndex, ZERO_MATRIX, false);
        bollardsDirty = true;
      } else if (p.kind === 'delineator') {
        this.delinPostMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        this.delinRefMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        delinDirty = true;
      } else if (p.kind === 'flag') {
        this.flagPoleMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        this.flagBannerMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        flagDirty = true;
      } else if (p.kind === 'chevron') {
        this.chevPostMesh?.thinInstanceSetMatrixAt(p.instanceIndex, p.origMatrix, false);
        const panelIdx = p.panelInstanceIndex ?? p.instanceIndex;
        if (p.chevronDir === 'left') {
          this.chevPanelLeftMesh?.thinInstanceSetMatrixAt(panelIdx, p.origMatrix, false);
        } else {
          this.chevPanelRightMesh?.thinInstanceSetMatrixAt(panelIdx, p.origMatrix, false);
        }
        chevDirty = true;
      } else if (p.kind === 'distBoard') {
        p.node?.setEnabled(true);
      }
    }

    if (lampsDirty) {
      this.lampPoleMesh?.thinInstanceBufferUpdated('matrix');
      this.lampBulbMesh?.thinInstanceBufferUpdated('matrix');
      this.lampStumpMesh?.thinInstanceBufferUpdated('matrix');
      if (this.lampStumpMesh) this.lampStumpMesh.isVisible = false;
      this.onLampBrokenChange?.(-1, false);
    }
    if (bollardsDirty) {
      this.bollardMesh?.thinInstanceBufferUpdated('matrix');
      this.bollardCapMesh?.thinInstanceBufferUpdated('matrix');
      this.bollardStumpMesh?.thinInstanceBufferUpdated('matrix');
      if (this.bollardStumpMesh) this.bollardStumpMesh.isVisible = false;
    }
    if (delinDirty) {
      this.delinPostMesh?.thinInstanceBufferUpdated('matrix');
      this.delinRefMesh?.thinInstanceBufferUpdated('matrix');
    }
    if (flagDirty) {
      this.flagPoleMesh?.thinInstanceBufferUpdated('matrix');
      this.flagBannerMesh?.thinInstanceBufferUpdated('matrix');
    }
    if (chevDirty) {
      this.chevPostMesh?.thinInstanceBufferUpdated('matrix');
      this.chevPanelLeftMesh?.thinInstanceBufferUpdated('matrix');
      this.chevPanelRightMesh?.thinInstanceBufferUpdated('matrix');
    }

    for (const d of this.allActiveDebris) {
      d.mesh.setEnabled(false);
    }
    this.allActiveDebris.length = 0;

    let sparksWereActive = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (this.sparks[i].active) {
        this.sparks[i].active = false;
        ZERO_MATRIX.copyToArray(this.sparkMatrices, i * 16);
        sparksWereActive = true;
      }
    }
    this.activeSparkCount = 0;
    if (sparksWereActive) {
      this.sparkMesh.thinInstanceBufferUpdated('matrix');
      this.sparkMesh.isVisible = false;
    }
  }

  public dispose() {
    for (const d of this.allActiveDebris) {
      d.mesh.dispose();
    }
    this.allActiveDebris.length = 0;
    this.debrisPool.clear();
    for (const tpl of this.templates.values()) {
      tpl.dispose();
    }
    this.templates.clear();
    this.lampStumpMesh?.dispose();
    this.bollardStumpMesh?.dispose();
    this.sparkMesh.dispose();
    this.stumpMetalMat.dispose();
    this.burntBulbMat.dispose();
    this.root.dispose();
  }
}
