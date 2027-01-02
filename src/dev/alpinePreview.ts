// ————————————————————————————————————————————————————————————————————————————
// DEV PREVIEW — "Pico Glacial" alpine scenery (AGENTE ALPES-2)
// Served by Vite at /alpine_preview.html (not part of the game bundle).
//
// Query string:
//   ?cam=geral|vila|teleferico|lago|arco_gelo|neve|chase   (default chase)
//   ?t=0.05 | 0.22 | 0.42 | 0.65 | 0.85    lap progress for chase
//   ?time=dia|alpendre|noite               lighting mood (default dia)
//   ?static=1     freeze animations at elapsed=12s (deterministic screenshots)
//   ?noshadow=1   disable the shadow generator
//   ?mobile=1     isMobile=true (fewer pines/cabins/flakes, no bunting)
//
// The preview forces the ALPINE circuit before importing mapLayout, builds a
// snow terrain + road ribbon + a flat ice ellipse for the map lake from
// mapLayout/mapDefs, then calls buildAlpineScenery() exactly like worldMap will.
// ————————————————————————————————————————————————————————————————————————————
(globalThis as unknown as { __CLASSIC_RACING_MAP__?: string }).__CLASSIC_RACING_MAP__ = 'alpine';

import {
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  FreeCamera,
  HemisphericLight,
  Mesh,
  PBRMaterial,
  Scene,
  ShadowGenerator,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';

const params = new URLSearchParams(window.location.search);
const camParam = params.get('cam') ?? 'chase';
const tParam = parseFloat(params.get('t') ?? '0.05');
const timeParam = params.get('time') ?? 'dia';
const isStatic = params.get('static') === '1';
const noShadow = params.get('noshadow') === '1';
const mobile = params.get('mobile') === '1';
const hud = document.getElementById('hud') as HTMLDivElement;
const errBox = document.getElementById('err') as HTMLDivElement;

function showError(msg: string): void {
  errBox.style.display = 'block';
  errBox.textContent = msg;
}

async function main(): Promise<void> {
  const ml = await import('../engine/world/mapLayout');
  const { buildAlpineScenery } = await import('../engine/world/alpine');
  const trk = await import('../engine/world/alpine/track');
  const { getActiveMapDef } = await import('../engine/world/mapDefs');
  const { VILLAGE_ANCHOR } = await import('../engine/world/alpine/village');
  const { CABLE_ANCHOR } = await import('../engine/world/alpine/cablecar');
  const { ICE_ARCH_ANCHOR } = await import('../engine/world/alpine/icearch');
  const vilaP = trk.straightestAround(VILLAGE_ANCHOR.progress, VILLAGE_ANCHOR.search);
  const teleP = trk.straightestAround(CABLE_ANCHOR.progress, CABLE_ANCHOR.search);
  const arcoP = trk.curviestAround(ICE_ARCH_ANCHOR.progress, ICE_ARCH_ANCHOR.search);
  const lakeDef = trk.lakeInfo();
  const lagoP = lakeDef ? trk.progressOfPoint(lakeDef.x, lakeDef.z) : 0.41;

  const isNight = timeParam === 'noite';
  const isDusk = timeParam === 'alpendre';

  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: false }, false);
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new Scene(engine);
  scene.clearColor = isNight
    ? new Color4(0.05, 0.07, 0.13, 1)
    : isDusk
      ? new Color4(0.93, 0.70, 0.72, 1)
      : new Color4(0.70, 0.83, 0.95, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogColor = isNight
    ? Color3.FromHexString('#111a2c')
    : isDusk
      ? Color3.FromHexString('#e9b4bc')
      : Color3.FromHexString('#cfe0f2');
  scene.fogDensity = isNight ? 0.0008 : 0.00055;
  scene.ambientColor = new Color3(0.2, 0.22, 0.26);
  scene.imageProcessingConfiguration.contrast = 1.12;
  scene.imageProcessingConfiguration.exposure = isDusk ? 0.95 : 0.98;
  scene.imageProcessingConfiguration.toneMappingEnabled = false;

  // ——— lights ———
  const hemi = new HemisphericLight('skyHemi', new Vector3(0.1, 1, 0.15), scene);
  const sunDir = (isDusk ? new Vector3(-0.88, 0.16, -0.45) : new Vector3(-0.5, 0.52, -0.69)).normalize().negate();
  if (isNight) {
    hemi.diffuse = Color3.FromHexString('#5f739e');
    hemi.groundColor = Color3.FromHexString('#1a2233');
    hemi.intensity = 0.36;
  } else if (isDusk) {
    hemi.diffuse = Color3.FromHexString('#ffc2c8');
    hemi.groundColor = Color3.FromHexString('#7c88a8');
    hemi.intensity = 0.62;
  } else {
    hemi.diffuse = Color3.FromHexString('#dbe9ff');
    hemi.groundColor = Color3.FromHexString('#9fb4cf');
    hemi.intensity = 0.66;
  }
  const sun = new DirectionalLight('arcticSun', sunDir, scene);
  if (isNight) {
    sun.diffuse = Color3.FromHexString('#8fa3d6');
    sun.specular = Color3.FromHexString('#5a6a9a');
    sun.intensity = 0.32;
  } else if (isDusk) {
    sun.diffuse = Color3.FromHexString('#ffb08a');
    sun.specular = Color3.FromHexString('#ff9a78');
    sun.intensity = 1.5;
  } else {
    sun.diffuse = Color3.FromHexString('#fff3de');
    sun.specular = Color3.FromHexString('#e8f0ff');
    sun.intensity = 1.55;
  }

  // ——— snow terrain from mapLayout.groundHeightAt ———
  const B = ml.MAP_BOUNDS;
  const terrain = new Mesh('previewSnowTerrain', scene);
  {
    const minX = B.minX - 40, maxX = B.maxX + 40, minZ = B.minZ - 40, maxZ = B.maxZ + 40;
    const NX = 76, NZ = 76;
    const pos: number[] = [];
    const idx: number[] = [];
    const cols: number[] = [];
    const wps = ml.TRACK_WAYPOINTS;
    const exactRoad = (x: number, z: number): number => {
      let b = Infinity;
      for (let k = 0; k < wps.length; k++) {
        const dx = x - wps[k].x, dz = z - wps[k].z;
        const sq = dx * dx + dz * dz;
        if (sq < b) b = sq;
      }
      return Math.sqrt(b);
    };
    const snowA = Color3.FromHexString('#eef4fb').toLinearSpace();
    const snowB = Color3.FromHexString('#dbe8f6').toLinearSpace();
    for (let iz = 0; iz <= NZ; iz++) {
      for (let ix = 0; ix <= NX; ix++) {
        const x = minX + ((maxX - minX) * ix) / NX;
        const z = minZ + ((maxZ - minZ) * iz) / NZ;
        const dR = exactRoad(x, z);
        const carve = dR < 16 ? 1.0 : dR < 34 ? 1.0 * (1 - (dR - 16) / 18) : 0;
        pos.push(x, ml.groundHeightAt(x, z) - carve, z);
        // very soft blue tint variation driven by height
        const shade = 0.9 + 0.1 * Math.sin(x * 0.01 + z * 0.013);
        cols.push(snowA.r * shade, snowA.g * shade, snowA.b * shade, 1);
        void snowB;
      }
    }
    const stride = NX + 1;
    for (let iz = 0; iz < NZ; iz++) {
      for (let ix = 0; ix < NX; ix++) {
        const a = iz * stride + ix, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals, { useRightHandedSystem: false });
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = normals;
    vd.colors = cols;
    vd.indices = idx;
    vd.applyToMesh(terrain, false);
    const snowMat = new PBRMaterial('previewSnow', scene);
    snowMat.albedoColor = Color3.White();
    snowMat.roughness = 0.92;
    snowMat.metallic = 0.0;
    snowMat.environmentIntensity = 0.25;
    snowMat.maxSimultaneousLights = 4;
    snowMat.fogEnabled = true;
    terrain.material = snowMat;
    terrain.convertToFlatShadedMesh();
  }

  // ——— road ribbon from mapLayout ———
  const buildRibbon = (name: string, width: number, yOff: number, colHex: string, dashed = false, lateral = 0): void => {
    const N = 360;
    const pts = ml.getSpacedCurvePoints(N);
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const p = pts[i % N];
      const prev = pts[(i - 1 + N) % N];
      const next = pts[(i + 1) % N];
      let tx = next.x - prev.x, tz = next.z - prev.z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      const rx = -tz, rz = tx;
      const cx2 = p.x + rx * lateral, cz2 = p.z + rz * lateral;
      const lx = cx2 - rx * width * 0.5, lz = cz2 - rz * width * 0.5;
      const rxp = cx2 + rx * width * 0.5, rzp = cz2 + rz * width * 0.5;
      pos.push(lx, ml.groundHeightAt(lx, lz) + yOff, lz);
      pos.push(rxp, ml.groundHeightAt(rxp, rzp) + yOff, rzp);
      if (i < N) {
        if (dashed && Math.floor(i / 3) % 2 === 1) continue;
        const a = i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals, { useRightHandedSystem: false });
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = normals;
    vd.indices = idx;
    const mesh = new Mesh(name, scene);
    vd.applyToMesh(mesh, false);
    mesh.isPickable = false;
    const mat = new PBRMaterial(`${name}Mat`, scene);
    mat.albedoColor = Color3.FromHexString(colHex);
    mat.roughness = 0.9;
    mat.metallic = 0.0;
    mat.maxSimultaneousLights = 3;
    mat.fogEnabled = true;
    mesh.material = mat;
  };
  buildRibbon('previewRoad', 14.5, 0.17, '#34363d');
  buildRibbon('previewRoadPlough', 19.5, 0.1, '#dfe9f4');
  buildRibbon('previewRoadEdgeL', 0.26, 0.2, '#e9f0f8', false, -6.55);
  buildRibbon('previewRoadEdgeR', 0.26, 0.2, '#e9f0f8', false, 6.55);
  buildRibbon('previewRoadCentre', 0.22, 0.2, '#f0d79a', true, 0);

  // ——— frozen lake plane for the map water definition (preview placeholder) ———
  const water = getActiveMapDef().water;
  if (water && water.kind === 'lake') {
    const lake = new Mesh('previewLakeIce', scene);
    const a = water.width * 0.5, b = water.depth * 0.5;
    const yBase = Math.max(ml.groundHeightAt(water.x, water.z), ml.WATER_LEVEL + 0.05);
    const pos: number[] = [water.x, yBase + 0.08, water.z];
    const idx: number[] = [];
    const sides = 28;
    for (let i = 0; i < sides; i++) {
      const ang = (i / sides) * Math.PI * 2;
      pos.push(water.x + Math.cos(ang) * a, yBase + 0.08, water.z + Math.sin(ang) * b);
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      idx.push(0, 1 + i, 1 + j);
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals, { useRightHandedSystem: false });
    const vd = new VertexData();
    vd.positions = pos;
    vd.normals = normals;
    vd.indices = idx;
    vd.applyToMesh(lake, false);
    const iceMat = new PBRMaterial('previewLakeMat', scene);
    iceMat.albedoColor = Color3.FromHexString('#bfe3ff');
    iceMat.roughness = 0.12;
    iceMat.metallic = 0.05;
    iceMat.environmentIntensity = 0.8;
    iceMat.emissiveColor = Color3.FromHexString('#1d3c56');
    iceMat.maxSimultaneousLights = 3;
    iceMat.fogEnabled = true;
    lake.material = iceMat;
    lake.isPickable = false;
  }

  // ——— alpine scenery (the deliverable) ———
  const worldRoot = new TransformNode('previewWorldRoot', scene);
  let shadowGen: ShadowGenerator | null = null;
  if (!noShadow) {
    shadowGen = new ShadowGenerator(1024, sun);
    shadowGen.darkness = 0.55;
    shadowGen.bias = 0.004;
    shadowGen.usePercentageCloserFiltering = false;
    const vilaP = trk.straightestAround(0.305, 0.04);
    const station = trk.siteAt(vilaP, 56, 20);
    const sd = sunDir;
    sun.position = new Vector3(station.x - sd.x * 210, 40 + sd.y * 210, station.z - sd.z * 210);
    sun.autoUpdateExtends = false;
    sun.autoCalcShadowZBounds = false;
    sun.shadowFrustumSize = 300;
    sun.shadowMinZ = 10;
    sun.shadowMaxZ = 560;
  }
  const t0 = performance.now();
  const sc = buildAlpineScenery(scene, worldRoot, {
    shadowGenerator: shadowGen,
    isMobile: mobile,
  });
  const buildMs = performance.now() - t0;

  // ——— cameras ———
  const camera = new FreeCamera('previewCam', new Vector3(0, 6, 0), scene);
  camera.minZ = 0.4;
  camera.maxZ = 3000;
  camera.fov = 0.86;
  scene.activeCameras = [camera];

  const groundAnchor = (p: number, lat: number, fwd = 0): Vector3 => {
    const s = trk.siteAt(p, lat, fwd);
    return new Vector3(s.x, s.y, s.z);
  };
  const chasePose = (t: number) => {
    const f0 = trk.frameAtProgress(t);
    const f1 = trk.frameAtProgress(t + 0.036);
    const y0 = ml.groundHeightAt(f0.x, f0.z);
    const y1 = ml.groundHeightAt(f1.x, f1.z);
    return {
      pos: new Vector3(f0.x + f0.tanX * 0.5, y0 + 2.45, f0.z + f0.tanZ * 0.5),
      target: new Vector3(f1.x, y1 + 2.9, f1.z),
    };
  };

  let viewLabel = '';
  const applyView = (name: string, t: number): void => {
    let pose: { pos: Vector3; target: Vector3 };
    let fov = 0.86;
    switch (name) {
      case 'vila': {
        const p = groundAnchor(vilaP, 14, -72);
        const tgt = groundAnchor(vilaP, 56, 26);
        pose = { pos: new Vector3(p.x, p.y + 8, p.z), target: new Vector3(tgt.x, tgt.y + 5.5, tgt.z) };
        break;
      }
      case 'vila_refugio': {
        const p = groundAnchor(vilaP, 28, 84);
        const tgt = groundAnchor(vilaP, 58, 84);
        pose = { pos: new Vector3(p.x, p.y + 7, p.z), target: new Vector3(tgt.x, tgt.y + 5.8, tgt.z) };
        break;
      }
      case 'teleferico': {
        const p = groundAnchor(teleP, 16, -64);
        const tgt = groundAnchor(teleP, 104, 4);
        pose = { pos: new Vector3(p.x, p.y + 9.5, p.z), target: new Vector3(tgt.x, tgt.y + 24, tgt.z) };
        break;
      }
      case 'lago': {
        const f = trk.frameAtProgress(lagoP);
        if (lakeDef) {
          const lx = f.x + (lakeDef.x - f.x) * 0.52;
          const lz = f.z + (lakeDef.z - f.z) * 0.52;
          pose = {
            pos: new Vector3(lx, ml.groundHeightAt(lx, lz) + 22, lz),
            target: new Vector3(lakeDef.x, ml.groundHeightAt(lakeDef.x, lakeDef.z) + 1.5, lakeDef.z),
          };
        } else {
          const p = groundAnchor(0.41, -30, -20);
          const tgt = groundAnchor(0.41, 78, 0);
          pose = { pos: new Vector3(p.x, p.y + 9, p.z), target: new Vector3(tgt.x, tgt.y + 2, tgt.z) };
        }
        break;
      }
      case 'arco_gelo': {
        const p = groundAnchor(arcoP - 0.026, 12, 0);
        const tgt = groundAnchor(arcoP, ICE_ARCH_ANCHOR.lateral, 0);
        pose = { pos: new Vector3(p.x, p.y + 3.8, p.z), target: new Vector3(tgt.x, tgt.y + 7, tgt.z) };
        break;
      }
      case 'neve': {
        const p = groundAnchor(0.535, 10, 0);
        const tgt = groundAnchor(0.535, 34, 22);
        pose = { pos: new Vector3(p.x, p.y + 2.6, p.z), target: new Vector3(tgt.x, tgt.y + 8.5, tgt.z) };
        break;
      }
      case 'pico': {
        const p = groundAnchor(vilaP, 22, -140);
        const tgt = groundAnchor(vilaP, 58, 30);
        pose = { pos: new Vector3(p.x, p.y + 5, p.z), target: new Vector3(tgt.x, tgt.y + 8, tgt.z) };
        break;
      }
      case 'geral': {
        pose = {
          pos: new Vector3(-170, 320, -520),
          target: new Vector3(260, 0, 120),
        };
        fov = 0.82;
        break;
      }
      case 'chase':
      default:
        pose = chasePose(t);
        break;
    }
    camera.fov = fov;
    camera.position.copyFrom(pose.pos);
    camera.setTarget(pose.target);
    viewLabel = `${name}${name === 'chase' ? ' t=' + t.toFixed(3) : ''} [${timeParam}]`;
    const meshList = scene.meshes.filter((m) => m.name.startsWith('alpine'));
    let alpineTris = 0;
    for (const m of meshList) alpineTris += m.getTotalIndices() / 3;
    let allTris = 0;
    for (const m of scene.meshes) allTris += m.getTotalIndices() / 3;
    hud.textContent =
      `${viewLabel}\n` +
      `cam: ${pose.pos.x.toFixed(0)}, ${pose.pos.y.toFixed(0)}, ${pose.pos.z.toFixed(0)}\n` +
      `alpineScenery: ${buildMs.toFixed(0)} ms · shadowCasters=${sc.shadowCasters.length}\n` +
      `alpine meshes=${meshList.length} · tris únicos=${alpineTris} · cena=${allTris}\n` +
      `âncoras: vila p=${vilaP.toFixed(3)} · tele p=${teleP.toFixed(3)} · arco p=${arcoP.toFixed(3)} · lago p=${lagoP.toFixed(3)}`;
  };
  applyView(camParam, Number.isFinite(tParam) ? tParam : 0.05);

  // ——— loop ———
  let elapsed = isStatic ? 12 : 0;
  let last = performance.now();
  scene.onBeforeRenderObservable.add(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!isStatic) elapsed += dt;
    sc.update(dt, elapsed);
  });
  engine.runRenderLoop(() => scene.render());
  window.addEventListener('resize', () => engine.resize());

  (window as unknown as { __alpinePreview?: unknown }).__alpinePreview = {
    scene,
    engine,
    camera,
    sc,
    setView: (name: string, t = 0.05) => applyView(name, t),
    applyView,
    getElapsed: () => elapsed,
  };
  setTimeout(() => {
    (window as unknown as { __alpinePreviewReady?: boolean }).__alpinePreviewReady = true;
  }, 700);
}

main().catch((err) => {
  console.error(err);
  showError(String(err && (err as Error).stack ? (err as Error).stack : err));
  if (hud) hud.textContent = 'ERRO — veja o box vermelho';
});
