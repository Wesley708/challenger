// ————————————————————————————————————————————————————————————————————————————
// DEV PREVIEW — "Cânion Vermelho" desert scenery (AGENTE MAPA-2 / METADE B)
// Served by Vite at /desert_preview.html (not part of the game bundle).
//
// Query string:
//   ?cam=geral|mesa1|arco|eolicas|posto|baloes|saguaros|chase   (default chase)
//   ?t=0.05 | 0.22 | 0.42 | 0.65 | 0.85   lap progress for chase / "geral" anchor
//   ?night=1      low blue-moon lighting (to inspect the neon sign)
//   ?static=1     freeze animations at elapsed=12s (deterministic screenshots)
//   ?noshadow=1   disable the shadow generator
//
// The preview forces the DESERT circuit before importing mapLayout (the module
// resolves the active map once at load), builds a simple sand terrain + road
// ribbon from mapLayout, then calls buildDesertScenery() exactly like worldMap
// will.
// ————————————————————————————————————————————————————————————————————————————
(globalThis as unknown as { __CLASSIC_RACING_MAP__?: string }).__CLASSIC_RACING_MAP__ = 'desert';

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
const night = params.get('night') === '1';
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
  const { buildDesertScenery } = await import('../engine/world/desert');
  const { siteAt, frameAtProgress } = await import('../engine/world/desert/track');
  const { SUN_DIR } = await import('../engine/world/dayNightSky');

  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: false }, false);
  engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new Scene(engine);
  scene.clearColor = night ? new Color4(0.07, 0.09, 0.15, 1) : new Color4(0.9, 0.66, 0.42, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogColor = night ? Color3.FromHexString('#141a2b') : Color3.FromHexString('#e9ab74');
  scene.fogDensity = night ? 0.0007 : 0.00045;
  scene.ambientColor = new Color3(0.2, 0.16, 0.14);
  scene.imageProcessingConfiguration.contrast = 1.22;
  scene.imageProcessingConfiguration.exposure = 0.92;
  scene.imageProcessingConfiguration.toneMappingEnabled = false;

  // ——— lights ———
  const hemi = new HemisphericLight('sunHemi', new Vector3(0.1, 1, 0.15), scene);
  if (night) {
    hemi.diffuse = Color3.FromHexString('#7d8fbd');
    hemi.groundColor = Color3.FromHexString('#241c22');
    hemi.intensity = 0.34;
  } else {
    hemi.diffuse = Color3.FromHexString('#ffe3bb');
    hemi.groundColor = Color3.FromHexString('#8a5236');
    hemi.intensity = 0.5;
  }
  const sun = new DirectionalLight('lowSun', SUN_DIR.negate(), scene);
  if (night) {
    sun.diffuse = Color3.FromHexString('#8fa3d6');
    sun.specular = Color3.FromHexString('#5a6a9a');
    sun.intensity = 0.3;
  } else {
    sun.diffuse = Color3.FromHexString('#ffd0a0');
    sun.specular = Color3.FromHexString('#ffb070');
    sun.intensity = 1.45;
  }

  // ——— simple sand terrain from mapLayout.groundHeightAt ———
  const terrain = new Mesh('previewTerrain', scene);
  {
    const minX = -470, maxX = 800, minZ = -640, maxZ = 730;
    const NX = 84, NZ = 84;
    const pos: number[] = [];
    const idx: number[] = [];
    const uvs: number[] = [];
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
    for (let iz = 0; iz <= NZ; iz++) {
      for (let ix = 0; ix <= NX; ix++) {
        const x = minX + ((maxX - minX) * ix) / NX;
        const z = minZ + ((maxZ - minZ) * iz) / NZ;
        // carve the coarse preview terrain under the road corridor so the ribbon stays visible
        const dR = exactRoad(x, z);
        const carve = dR < 16 ? 1.0 : dR < 34 ? 1.0 * (1 - (dR - 16) / 18) : 0;
        pos.push(x, ml.groundHeightAt(x, z) - carve, z);
        uvs.push(ix / NX, iz / NZ);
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
    vd.uvs = uvs;
    vd.indices = idx;
    vd.applyToMesh(terrain, false);
    const sandMat = new PBRMaterial('previewSand', scene);
    sandMat.albedoColor = Color3.FromHexString('#d8a55f');
    sandMat.roughness = 0.96;
    sandMat.metallic = 0.0;
    sandMat.maxSimultaneousLights = 4;
    sandMat.fogEnabled = true;
    terrain.material = sandMat;
    terrain.convertToFlatShadedMesh();
  }

  // ——— procedural road ribbon + lane markings from mapLayout ———
  const buildRibbon = (
    name: string,
    width: number,
    yOff: number,
    colHex: string,
    dashed = false,
    lateral = 0,
  ): void => {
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
      const cxp = p.x + rx * lateral, czp = p.z + rz * lateral;
      const lxp = cxp - rx * width * 0.5, lzp = czp - rz * width * 0.5;
      const rxp = cxp + rx * width * 0.5, rzp = czp + rz * width * 0.5;
      pos.push(lxp, ml.groundHeightAt(lxp, lzp) + yOff, lzp);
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
  buildRibbon('previewRoad', 14.5, 0.17, '#33333a');
  buildRibbon('previewRoadGravel', 19.5, 0.1, '#b08a62');
  buildRibbon('previewRoadEdgeL', 0.24, 0.2, '#e6dcc6', false, -6.55);
  buildRibbon('previewRoadEdgeR', 0.24, 0.2, '#e6dcc6', false, 6.55);
  buildRibbon('previewRoadCentre', 0.22, 0.2, '#e8cf8a', true, 0);

  // ——— desert scenery (the deliverable) ———
  const worldRoot = new TransformNode('previewWorldRoot', scene);
  let shadowGen: ShadowGenerator | null = null;
  if (!noShadow) {
    shadowGen = new ShadowGenerator(1024, sun);
    shadowGen.darkness = 0.58;
    shadowGen.bias = 0.004;
    shadowGen.usePercentageCloserFiltering = false;
    const station = siteAt(0.125, 56);
    sun.position = new Vector3(
      station.x + SUN_DIR.x * 190,
      40 + SUN_DIR.y * 190,
      station.z + SUN_DIR.z * 190,
    );
    sun.autoUpdateExtends = false;
    sun.autoCalcShadowZBounds = false;
    sun.shadowFrustumSize = 280;
    sun.shadowMinZ = 10;
    sun.shadowMaxZ = 520;
  }
  const t0 = performance.now();
  const sc = buildDesertScenery(scene, worldRoot, {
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

  const groundAnchor = (p: number, lat: number, fwd = 0) => {
    const s = siteAt(p, lat, fwd);
    return new Vector3(s.x, s.y, s.z);
  };
  const chasePose = (t: number) => {
    const f0 = frameAtProgress(t);
    const f1 = frameAtProgress(t + 0.036);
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
    const camName = night && name === 'chase' && !params.get('cam') ? 'posto' : name;
    switch (camName) {
      case 'mesa1': {
        const p = groundAnchor(0.168, 24);
        const tgt = groundAnchor(0.145, 138);
        pose = { pos: new Vector3(p.x, p.y + 8, p.z), target: new Vector3(tgt.x, tgt.y + 30, tgt.z) };
        break;
      }
      case 'arco': {
        const p = groundAnchor(0.226, 13);
        const tgt = groundAnchor(0.255, 50);
        pose = { pos: new Vector3(p.x, p.y + 3.4, p.z), target: new Vector3(tgt.x, tgt.y + 8.5, tgt.z) };
        break;
      }
      case 'eolicas': {
        const p = groundAnchor(0.44, 15);
        const tgt = groundAnchor(0.5, -125);
        pose = { pos: new Vector3(p.x, p.y + 4, p.z), target: new Vector3(tgt.x, tgt.y + 26, tgt.z) };
        break;
      }
      case 'posto': {
        const p = groundAnchor(0.094, 20);
        const tgt = groundAnchor(0.125, 53);
        pose = { pos: new Vector3(p.x, p.y + 8.5, p.z), target: new Vector3(tgt.x, tgt.y + 4.8, tgt.z) };
        break;
      }
      case 'posto_neon': {
        const p = groundAnchor(0.118, 16);
        const tgt = groundAnchor(0.12, 45);
        pose = { pos: new Vector3(p.x, p.y + 7.5, p.z), target: new Vector3(tgt.x, tgt.y + 8.2, tgt.z) };
        break;
      }
      case 'baloes': {
        const p = groundAnchor(0.27, 12);
        const tgt = groundAnchor(0.29, -110);
        pose = { pos: new Vector3(p.x, p.y + 3.2, p.z), target: new Vector3(tgt.x, tgt.y + 64, tgt.z) };
        break;
      }
      case 'saguaros': {
        const p = groundAnchor(0.156, 14);
        const tgt = groundAnchor(0.165, 29);
        pose = { pos: new Vector3(p.x, p.y + 2.7, p.z), target: new Vector3(tgt.x, tgt.y + 2.0, tgt.z) };
        break;
      }
      case 'geral': {
        pose = {
          pos: new Vector3(-230, 330, -470),
          target: new Vector3(320, 0, 120),
        };
        camera.fov = 0.8;
        break;
      }
      case 'chase':
      default:
        pose = chasePose(t);
        break;
    }
    if (camName !== 'geral') camera.fov = 0.86;
    camera.position.copyFrom(pose.pos);
    camera.setTarget(pose.target);
    viewLabel = `${camName}${camName === 'chase' ? ' t=' + t.toFixed(3) : ''}${night ? ' [noite]' : ''}`;
    hud.textContent =
      `${viewLabel}\n` +
      `cam: ${pose.pos.x.toFixed(0)}, ${pose.pos.y.toFixed(0)}, ${pose.pos.z.toFixed(0)}\n` +
      `desertScenery: ${buildMs.toFixed(0)} ms · shadowCasters=${sc.shadowCasters.length}\n` +
      `meshes=${scene.meshes.length} · tris≈${Math.round(scene.getTotalVertices() / 3)}`;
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

  (window as unknown as { __desertPreview?: unknown }).__desertPreview = {
    scene,
    engine,
    camera,
    sc,
    setView: (name: string, t = 0.05) => applyView(name, t),
    applyView,
    getElapsed: () => elapsed,
  };
  // signal readiness for automation
  setTimeout(() => {
    (window as unknown as { __desertPreviewReady?: boolean }).__desertPreviewReady = true;
  }, 600);
}

main().catch((err) => {
  console.error(err);
  showError(String(err && (err as Error).stack ? (err as Error).stack : err));
  if (hud) hud.textContent = 'ERRO — veja o box vermelho';
});
