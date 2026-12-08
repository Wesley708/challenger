import {
  AbstractMesh,
  AssetContainer,
  Color3,
  Mesh,
  PBRMaterial,
  Quaternion,
  Scene,
  ShadowGenerator,
  TransformNode,
} from '@babylonjs/core';
import {
  CAR_SPECS,
  type CarControlFlags,
  type CarInputState,
  ChallengerMechanicsController,
  extractCarRig,
  isCarShadowCasterMesh,
} from './carMechanics';
import type { CollisionSparkEvent } from './collisionSparks';
import type { DestructibleVehicleCollider } from './destructibleProps';
import type { ExhaustVehicleSource } from './exhaustSmoke';
import type { SkidVehicleSource } from './skidMarks';
import {
  driveSurfaceHeightAt,
  findNearestWaypointIdx,
  FINISH_T,
  getCircuitLength,
  getTrackProgressFromXZ,
  isBridgeCorridor,
  TRACK_WAYPOINTS,
} from './mapLayout';
import { aplicarEstiloLowPoly, criarSombraContato } from './worldMap';

export interface NpcTelemetryDot {
  id: number;
  name: string;
  colorHex: string;
  posX: number;
  posZ: number;
  yawRad: number;
  totalProgress: number;
}

export interface NpcAudioSource {
  id: number;
  posX: number;
  posY: number;
  posZ: number;
  vx: number;
  vz: number;
  rpm: number;
  throttle: number;
}

interface NpcSpec {
  id: number;
  name: string;
  cssHex: string;
  startX: number;
  startZ: number;
  baseTopSpeedMs: number;
  cornerSkill: number;
  preferredLane: number;
  aggression: number; // 0.6 .. 1.0
  brakingBias: number; // 0.94 .. 1.06 (>1 freia mais tarde e mergulha por dentro; <1 prioriza saída)
  defensiveness: number; // 0.3 .. 0.9
  consistency: number; // 0.88 .. 0.98
}

const NPC_SPECS: NpcSpec[] = [
  {
    id: 1,
    name: 'Vortex #17',
    cssHex: '#f97316',
    startX: -3.0,
    startZ: 14.5,
    baseTopSpeedMs: 67.7,
    cornerSkill: 1.07,
    preferredLane: 2.1, // +right = -X side (matches startX -3.0, zero crossing!)
    aggression: 0.98,
    brakingBias: 1.06,
    defensiveness: 0.72,
    consistency: 0.91,
  },
  {
    id: 2,
    name: 'Plum Fury #44',
    cssHex: '#a855f7',
    startX: 3.0,
    startZ: 9.5,
    baseTopSpeedMs: 67.2,
    cornerSkill: 1.06,
    preferredLane: -2.1, // -right = +X side (matches startX +3.0, zero crossing!)
    aggression: 0.84,
    brakingBias: 0.95,
    defensiveness: 0.88,
    consistency: 0.98,
  },
  {
    id: 3,
    name: 'Venom #08',
    cssHex: '#84cc16',
    startX: -3.0,
    startZ: -6.5,
    baseTopSpeedMs: 66.5,
    cornerSkill: 1.04,
    preferredLane: 1.9, // +right = -X side (matches startX -3.0, zero crossing!)
    aggression: 0.80,
    brakingBias: 1.01,
    defensiveness: 0.58,
    consistency: 0.95,
  },
  {
    id: 4,
    name: 'Cobalt #23',
    cssHex: '#3b82f6',
    startX: 3.0,
    startZ: -11.5,
    baseTopSpeedMs: 65.8,
    cornerSkill: 1.02,
    preferredLane: -1.9, // -right = +X side (matches startX +3.0, zero crossing!)
    aggression: 0.68,
    brakingBias: 0.96,
    defensiveness: 0.38,
    consistency: 0.93,
  },
];

const DEG2RAD = Math.PI / 180;

const NPC_FLAGS: CarControlFlags = {
  doorsOpen: false,
  headlightsOn: true,
  hazardsOn: false,
  transmissionMode: 'auto',
  driveMode: 'sport',
};

const NPC_SLIPSTREAM_FLAGS: CarControlFlags = {
  doorsOpen: false,
  headlightsOn: true,
  hazardsOn: false,
  transmissionMode: 'auto',
  driveMode: 'sport',
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

interface NpcCarInstance {
  spec: NpcSpec;
  controller: ChallengerMechanicsController;
  blobShadow: Mesh;
  shadowCasters: AbstractMesh[];
  inShadowRange: boolean;
  prevX: number;
  prevZ: number;
  trackIdx: number;
  laneOffset: number;
  smoothLane: number;
  apexBias: number;
  avoidOffset: number;
  avoidLockTimer: number;
  lockedPassLane: number | null;
  defendLockTimer: number;
  defendBlend: number;
  defendTargetLane: number;
  brakeErrorCooldown: number;
  brakeErrorTimer: number;
  brakeErrorSeverity: number;
  brakeErrorExitDir: number;
  wideExitOffset: number;
  slipstreamTimer: number;
  completedLaps: number;
  lapProgress: number;
  prevLapProgress: number;
  checkpointMask: number;
  lastInput: CarInputState;
  lastRpm: number;
  lastGear: number;
  prevThrottle: number;
  backfireCooldown: number;
  heatBurst: number;
  stuckTimer: number;
  reverseTimer: number;
  postReverseTimer: number;
}

interface RacingLineTable {
  lanes: Float64Array;
  curvs: Float64Array;
  signedCurvs: Float64Array;
}

let cachedRacingLine: RacingLineTable | null = null;

function getOptimalRacingLine(totalLen: number): RacingLineTable {
  if (cachedRacingLine) return cachedRacingLine;

  const n = TRACK_WAYPOINTS.length;
  const segLen = totalLen / n;
  const wx = new Float64Array(n);
  const wz = new Float64Array(n);
  const rx = new Float64Array(n);
  const rz = new Float64Array(n);
  const lanes = new Float64Array(n);
  const maxLane = new Float64Array(n);
  const signedCurvs = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const w = TRACK_WAYPOINTS[i];
    wx[i] = w.x;
    wz[i] = w.z;
    rx[i] = w.rightX;
    rz[i] = w.rightZ;
    maxLane[i] = isBridgeCorridor(w.x, w.z) ? 5.2 : 6.2;

    const p3 = TRACK_WAYPOINTS[(i - 3 + n) % n];
    const n3 = TRACK_WAYPOINTS[(i + 3) % n];
    signedCurvs[i] =
      ((n3.tanX - p3.tanX) * w.rightX + (n3.tanZ - p3.tanZ) * w.rightZ) / (6 * segLen);
  }

  // Solve minimum squared-curvature Outside-Inside-Outside path using signed turning angle
  const s = 4;
  const curvAt = (idx: number): number => {
    const im = (idx - s + n) % n;
    const ip = (idx + s) % n;
    const xm = wx[im] + rx[im] * lanes[im];
    const zm = wz[im] + rz[im] * lanes[im];
    const xi = wx[idx] + rx[idx] * lanes[idx];
    const zi = wz[idx] + rz[idx] * lanes[idx];
    const xp = wx[ip] + rx[ip] * lanes[ip];
    const zp = wz[ip] + rz[ip] * lanes[ip];
    const d1x = xi - xm;
    const d1z = zi - zm;
    const d2x = xp - xi;
    const d2z = zp - zi;
    const l1 = Math.hypot(d1x, d1z) + 1e-6;
    const l2 = Math.hypot(d2x, d2z) + 1e-6;
    const theta = Math.atan2(d1x * d2z - d1z * d2x, d1x * d2x + d1z * d2z);
    return theta / ((l1 + l2) * 0.5);
  };

  for (let iter = 0; iter < 220; iter++) {
    for (let i = 0; i < n; i++) {
      const im = (i - s + n) % n;
      const ip = (i + s) % n;
      const l0 = lanes[i];
      const eps = 0.05;
      lanes[i] = l0 + eps;
      const kmP = curvAt(im);
      const kiP = curvAt(i);
      const kpP = curvAt(ip);
      const cP = (kmP * kmP + kiP * kiP + kpP * kpP) * 1e5 + (l0 + eps) * (l0 + eps) * 0.0018;
      lanes[i] = l0 - eps;
      const kmM = curvAt(im);
      const kiM = curvAt(i);
      const kpM = curvAt(ip);
      const cM = (kmM * kmM + kiM * kiM + kpM * kpM) * 1e5 + (l0 - eps) * (l0 - eps) * 0.0018;
      const g = (cP - cM) / (2 * eps);
      lanes[i] = clamp(l0 - g * 0.018, -maxLane[i], maxLane[i]);
    }
  }

  const smoothBuf = new Float64Array(n);
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < n; i++) {
      smoothBuf[i] = 0.25 * lanes[(i - 1 + n) % n] + 0.5 * lanes[i] + 0.25 * lanes[(i + 1) % n];
    }
    lanes.set(smoothBuf);
  }

  const px = new Float64Array(n);
  const pz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = wx[i] + rx[i] * lanes[i];
    pz[i] = wz[i] + rz[i] * lanes[i];
  }

  const curvs = new Float64Array(n);
  const spanCurvArr = (ax: Float64Array, az: Float64Array, idx: number, step: number): number => {
    const i0 = (idx - step + n) % n;
    const i2 = (idx + step) % n;
    const v1x = ax[idx] - ax[i0];
    const v1z = az[idx] - az[i0];
    const v2x = ax[i2] - ax[idx];
    const v2z = az[i2] - az[idx];
    const l1 = Math.hypot(v1x, v1z) + 1e-6;
    const l2 = Math.hypot(v2x, v2z) + 1e-6;
    const dot = clamp((v1x * v2x + v1z * v2z) / (l1 * l2), -1, 1);
    return Math.acos(dot) / ((l1 + l2) * 0.5);
  };

  for (let i = 0; i < n; i++) {
    curvs[i] = Math.max(
      spanCurvArr(px, pz, i, 5),
      spanCurvArr(px, pz, i, 3) * 0.96,
      spanCurvArr(px, pz, i, 2) * 0.86,
      spanCurvArr(wx, wz, i, 2) * 0.62,
    );
  }

  cachedRacingLine = { lanes, curvs, signedCurvs };
  return cachedRacingLine;
}

interface ObstacleSample {
  ahead: number;
  latDiff: number;
  oLat: number;
  speed: number;
}

export class NpcRacerManager {
  private npcs: NpcCarInstance[] = [];
  private exhaustSourcesBuf: ExhaustVehicleSource[] = [];
  private skidSourcesBuf: SkidVehicleSource[] = [];
  private destructibleCollidersBuf: DestructibleVehicleCollider[] = [];
  private telemetryDotsBuf: NpcTelemetryDot[] = [];
  private audioSourcesBuf: NpcAudioSource[] = [];
  private sparkEventsBuf: CollisionSparkEvent[] = [];
  private obstaclesBuf: ObstacleSample[] = Array.from({ length: 6 }, () => ({
    ahead: 0,
    latDiff: 0,
    oLat: 0,
    speed: 0,
  }));
  private readonly totalLen = getCircuitLength();
  private readonly signedCurvatures: Float64Array;
  private readonly racingLanes: Float64Array;
  private readonly racingCurvs: Float64Array;
  private readonly isSoftwareGl: boolean;
  private raceElapsed = 0;
  private playerWpHint = 0;
  private playerTotalProgress = 0;

  constructor(
    scene: Scene,
    container: AssetContainer,
    shadowGenerator: ShadowGenerator | null = null,
    isSoftwareGl = false,
  ) {
    this.isSoftwareGl = isSoftwareGl;
    const lineTable = getOptimalRacingLine(this.totalLen);
    this.racingLanes = lineTable.lanes;
    this.racingCurvs = lineTable.curvs;
    this.signedCurvatures = lineTable.signedCurvs;
    this.spawnNpcs(scene, container, shadowGenerator);
  }

  public getProgressFromXZ(x: number, z: number, hintIdx?: number) {
    return getTrackProgressFromXZ(x, z, hintIdx);
  }

  public getShadowCasterMeshes(): AbstractMesh[] {
    const casters: AbstractMesh[] = [];
    for (const npc of this.npcs) {
      const prefix = `npc${npc.spec.id}_`;
      for (const mesh of npc.controller.rig.root.getChildMeshes(false)) {
        const clean = mesh.name.startsWith(prefix) ? mesh.name.slice(prefix.length) : mesh.name;
        if (clean.includes('Glass') || clean.includes('CreaseLines') || clean === 'blobShadow') continue;
        casters.push(mesh);
      }
    }
    return casters;
  }

  private spawnNpcs(scene: Scene, container: AssetContainer, shadowGenerator: ShadowGenerator | null) {
    for (const spec of NPC_SPECS) {
      const prefix = `npc${spec.id}_`;
      const inst = container.instantiateModelsToScene(
        (name) => `${prefix}${name}`,
        false,
        { doNotInstantiate: true },
      );

      const root = (inst.rootNodes[0] as TransformNode) ?? new TransformNode(`${prefix}root`, scene);
      root.rotationQuaternion = Quaternion.Identity();

      // Clone paint & lamp materials per NPC so paint color and independent brake lights never bleed across cars
      const customMatCache = new Map<string, PBRMaterial>();
      for (const node of [root, ...root.getDescendants(false)]) {
        if (!(node instanceof AbstractMesh)) continue;
        node.receiveShadows = true;
        const m = node.material;
        if (!(m instanceof PBRMaterial)) continue;

        if (m.name === 'CarPaint_Crimson') {
          let painted = customMatCache.get(m.name);
          if (!painted) {
            painted = m.clone(`${prefix}Paint`);
            painted.albedoColor = Color3.FromHexString(spec.cssHex);
            painted.roughness = 0.35;
            painted.metallic = 0.2;
            painted.environmentIntensity = 0.4;
            painted.clearCoat.isEnabled = false;
            customMatCache.set(m.name, painted);
          }
          node.material = painted;
        } else if (m.name === 'Lamp_Headlight') {
          let hl = customMatCache.get(m.name);
          if (!hl) {
            hl = m.clone(`${prefix}Headlight`);
            hl.emissiveColor = Color3.FromHexString('#fff2d4');
            hl.emissiveIntensity = 1.6;
            customMatCache.set(m.name, hl);
          }
          node.material = hl;
        } else if (m.name === 'Lamp_Taillight') {
          let tl = customMatCache.get(m.name);
          if (!tl) {
            tl = m.clone(`${prefix}Taillight`);
            tl.albedoColor = Color3.FromHexString('#3a0402');
            tl.emissiveColor = Color3.FromHexString('#cc2900');
            tl.emissiveIntensity = 1.2;
            customMatCache.set(m.name, tl);
          }
          node.material = tl;
        } else if (m.name === 'Lamp_Marker' || m.name === 'Lamp_RearMarker') {
          let mk = customMatCache.get(m.name);
          if (!mk) {
            mk = m.clone(`${prefix}${m.name}`);
            customMatCache.set(m.name, mk);
          }
          node.material = mk;
        }
      }

      const rig = extractCarRig(root, prefix);
      aplicarEstiloLowPoly(root.getChildMeshes(false), {
        isCarro: true,
        gerarSombra: false,
        receberSombra: true,
        shadowGenerator: null,
        preserveEmissive: true,
      });

      for (const m of root.getChildMeshes(false)) {
        if (typeof m.disableEdgesRendering === 'function') {
          m.disableEdgesRendering();
        }
        if (m instanceof Mesh) {
          try {
            m.convertToFlatShadedMesh();
          } catch {
            // ignore
          }
        }
        if (m.material && 'wireframe' in m.material) {
          (m.material as { wireframe: boolean }).wireframe = false;
        }
      }

      const controller = new ChallengerMechanicsController(
        rig,
        scene,
        this.isSoftwareGl,
        CAR_SPECS.challenger,
        {
          enableHeadlightSpots: false,
          initialX: spec.startX,
          initialZ: spec.startZ,
          physPrefix: prefix,
        },
      );

      const blobShadow = criarSombraContato(scene, 2.78, 5.6);
      blobShadow.parent = rig.root;
      blobShadow.position.set(0, 0.02, 0);
      blobShadow.rotationQuaternion = Quaternion.Identity();

      const idleInput: CarInputState = {
        throttle: 0,
        brake: 0,
        steerInput: 0,
        handbrake: true,
        revBlip: false,
      };
      controller.postPhysicsSync(1 / 60, idleInput, NPC_FLAGS, this.isSoftwareGl);

      const npcShadowCasters: AbstractMesh[] = [];
      const inShadowRange =
        Boolean(shadowGenerator) &&
        Math.abs(spec.startX) <= 64 &&
        Math.abs(spec.startZ) <= 64;
      for (const mesh of root.getChildMeshes(false)) {
        if (isCarShadowCasterMesh(mesh, prefix)) {
          npcShadowCasters.push(mesh);
          if (inShadowRange && shadowGenerator) {
            shadowGenerator.addShadowCaster(mesh, false);
          }
        }
      }

      const startInfo = this.getProgressFromXZ(spec.startX, spec.startZ);
      this.npcs.push({
        spec,
        controller,
        blobShadow,
        shadowCasters: npcShadowCasters,
        inShadowRange,
        prevX: spec.startX,
        prevZ: spec.startZ,
        trackIdx: startInfo.wpIdx,
        laneOffset: spec.preferredLane,
        smoothLane: spec.preferredLane,
        apexBias: 0,
        avoidOffset: 0,
        avoidLockTimer: 0,
        lockedPassLane: null,
        defendLockTimer: 0,
        defendBlend: 0,
        defendTargetLane: 0,
        brakeErrorCooldown: 0,
        brakeErrorTimer: 0,
        brakeErrorSeverity: 0,
        brakeErrorExitDir: 0,
        wideExitOffset: 0,
        slipstreamTimer: 0,
        completedLaps: 0,
        lapProgress: startInfo.progress > 0.85 ? startInfo.progress - 1 : startInfo.progress,
        prevLapProgress: startInfo.progress,
        checkpointMask: 0,
        lastInput: idleInput,
        lastRpm: 840,
        lastGear: 1,
        prevThrottle: 0,
        backfireCooldown: 0,
        heatBurst: 0,
        stuckTimer: 0,
        reverseTimer: 0,
        postReverseTimer: 0,
      });
    }
  }

  public updateShadowCasters(
    playerX: number,
    playerZ: number,
    shadowGenerator: ShadowGenerator | null,
  ) {
    if (!shadowGenerator) return;
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const inRange =
        Math.abs(npc.controller.pos.x - playerX) <= 64 &&
        Math.abs(npc.controller.pos.z - playerZ) <= 64;
      if (inRange === npc.inShadowRange) continue;
      npc.inShadowRange = inRange;
      for (let m = 0; m < npc.shadowCasters.length; m++) {
        if (inRange) {
          shadowGenerator.addShadowCaster(npc.shadowCasters[m], false);
        } else {
          shadowGenerator.removeShadowCaster(npc.shadowCasters[m], false);
        }
      }
    }
  }

  public resetRace() {
    this.raceElapsed = 0;
    this.playerWpHint = 0;
    this.playerTotalProgress = 0;
    const idleInput: CarInputState = {
      throttle: 0,
      brake: 0,
      steerInput: 0,
      handbrake: true,
      revBlip: false,
    };
    for (const npc of this.npcs) {
      npc.controller.resetPosition(npc.spec.startX, npc.spec.startZ);
      npc.prevX = npc.spec.startX;
      npc.prevZ = npc.spec.startZ;
      npc.smoothLane = npc.spec.preferredLane;
      npc.apexBias = 0;
      npc.avoidOffset = 0;
      npc.avoidLockTimer = 0;
      npc.lockedPassLane = null;
      npc.defendLockTimer = 0;
      npc.defendBlend = 0;
      npc.defendTargetLane = 0;
      npc.brakeErrorCooldown = 0;
      npc.brakeErrorTimer = 0;
      npc.brakeErrorSeverity = 0;
      npc.brakeErrorExitDir = 0;
      npc.wideExitOffset = 0;
      npc.slipstreamTimer = 0;
      npc.completedLaps = 0;
      const startInfo = this.getProgressFromXZ(npc.spec.startX, npc.spec.startZ);
      npc.trackIdx = startInfo.wpIdx;
      npc.lapProgress = startInfo.progress > 0.85 ? startInfo.progress - 1 : startInfo.progress;
      npc.prevLapProgress = npc.lapProgress;
      npc.checkpointMask = 0;
      npc.lastInput = idleInput;
      npc.lastRpm = 840;
      npc.lastGear = 1;
      npc.prevThrottle = 0;
      npc.backfireCooldown = 0;
      npc.heatBurst = 0;
      npc.stuckTimer = 0;
      npc.reverseTimer = 0;
      npc.postReverseTimer = 0;
      npc.controller.postPhysicsSync(1 / 60, idleInput, NPC_FLAGS, this.isSoftwareGl);
    }
  }

  public prePhysicsStep(
    dt: number,
    playerPos: { x: number; z: number; speed: number },
    raceStarted: boolean,
    playerTotalProgress?: number,
  ) {
    const safeDt = Math.min(dt, 0.05);
    const n = TRACK_WAYPOINTS.length;
    const segLen = this.totalLen / n;

    if (raceStarted) {
      this.raceElapsed += safeDt;
      if (playerTotalProgress !== undefined) {
        this.playerTotalProgress = playerTotalProgress;
      } else {
        const pInfo = getTrackProgressFromXZ(playerPos.x, playerPos.z, this.playerWpHint);
        this.playerWpHint = pInfo.wpIdx;
        this.playerTotalProgress =
          pInfo.progress > 0.88 && this.raceElapsed < 15 ? pInfo.progress - 1 : pInfo.progress;
      }
    }

    const isLaunchPhase = raceStarted && this.raceElapsed < 2.2;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const ctrl = npc.controller;
      npc.prevX = ctrl.pos.x;
      npc.prevZ = ctrl.pos.z;

      // Organic pace balance: trailing NPCs attack corners harder; leaders ease slightly on corner exits
      const npcTotalProg = npc.completedLaps + npc.lapProgress;
      const progDiff = this.playerTotalProgress - npcTotalProg;
      const catchupNorm =
        this.raceElapsed > 3.0 && progDiff > 0.02
          ? clamp((progDiff - 0.02) / 0.10, 0, 1)
          : 0;
      const leaderEaseNorm =
        this.raceElapsed > 3.0 && progDiff < -0.08
          ? clamp((-progDiff - 0.08) / 0.14, 0, 1)
          : 0;
      const dynamicCornerSkill = npc.spec.cornerSkill * (1.0 + catchupNorm * 0.08);
      const comfortBrakePaceMult = 1.0 + catchupNorm * 0.10;

      npc.trackIdx = findNearestWaypointIdx(ctrl.pos.x, ctrl.pos.z, npc.trackIdx);
      const currWp = TRACK_WAYPOINTS[npc.trackIdx];
      const currLat = (ctrl.pos.x - currWp.x) * currWp.rightX + (ctrl.pos.z - currWp.z) * currWp.rightZ;
      const onBridge = isBridgeCorridor(ctrl.pos.x, ctrl.pos.z);
      const safeAsphaltLimit = onBridge ? 5.2 : 6.2;
      const passSafeLimit = onBridge ? 4.4 : 5.4;

      // Emergency failsafe ONLY if a car physically clips outside the perimeter barriers
      const inPitZone = Math.abs(ctrl.pos.x) < 35 && ctrl.pos.z > -62 && ctrl.pos.z < 68;
      const maxBarrierLat = inPitZone ? 33.5 : onBridge ? 7.9 : 11.5;
      if (Math.abs(currLat) > maxBarrierLat) {
        const safeLat = inPitZone ? 31.0 : safeAsphaltLimit;
        const clampedLat = clamp(currLat, -safeLat, safeLat);
        const wpYaw = Math.atan2(currWp.tanX, currWp.tanZ);
        const yDiff = wrapAngle(wpYaw - ctrl.yaw);
        ctrl.syncExternalPose(
          currWp.x + currWp.rightX * clampedLat,
          currWp.z + currWp.rightZ * clampedLat,
          ctrl.yaw + yDiff * 0.65,
          0.82,
        );
      }

      const absSpeed = Math.abs(ctrl.speed);
      const baseLookMeters = isLaunchPhase ? 11.5 : clamp(6.8 + absSpeed * 0.23, 6.8, 17.5);
      const lookMeters = Math.abs(currLat) > 6.3 ? clamp(baseLookMeters * 1.15, 8.0, 20.0) : baseLookMeters;

      // Sample nearby traffic, direct trailing pressure & slipstream alignment in track coordinates
      let obsCount = 0;
      let inSlipstreamNow = false;
      let playerAhead = 999;
      let playerLatDiff = 0;
      let underDirectPressure = false;
      const sampleObstacleCar = (ox: number, oz: number, oSpeed: number, isPlayerCar = false) => {
        const dx = ox - ctrl.pos.x;
        const dz = oz - ctrl.pos.z;
        const ahead = dx * currWp.tanX + dz * currWp.tanZ;
        const latDiff = dx * currWp.rightX + dz * currWp.rightZ;
        if (isPlayerCar) {
          playerAhead = ahead;
          playerLatDiff = latDiff;
        }
        if (ahead >= -4.5 && ahead <= 36.0) {
          const slot = this.obstaclesBuf[obsCount++];
          slot.ahead = ahead;
          slot.latDiff = latDiff;
          slot.oLat = currLat + latDiff;
          slot.speed = oSpeed;
        }
        if (ahead >= -14.0 && ahead <= 3.5 && Math.abs(latDiff) < 4.5 && oSpeed > 12.0) {
          underDirectPressure = true;
        }
        if (!isLaunchPhase && ahead >= 3.5 && ahead <= 28.0 && Math.abs(latDiff) < 1.85 && ctrl.speed > 18.0) {
          inSlipstreamNow = true;
        }
      };

      sampleObstacleCar(playerPos.x, playerPos.z, playerPos.speed, true);
      for (let j = 0; j < this.npcs.length; j++) {
        if (i !== j) {
          sampleObstacleCar(this.npcs[j].controller.pos.x, this.npcs[j].controller.pos.z, this.npcs[j].controller.speed);
        }
      }

      if (inSlipstreamNow) {
        npc.slipstreamTimer = 0.45;
      } else {
        npc.slipstreamTimer = Math.max(0, npc.slipstreamTimer - safeDt);
      }
      const hasSlipstream = npc.slipstreamTimer > 0;
      // Match real Sport top speed (gearMax * 1.05 = 67.725 m/s)
      const maxCarTop = ctrl.spec.gearMaxSpeeds[ctrl.spec.gearMaxSpeeds.length - 1] * 1.05;
      const effectiveTopSpeed = clamp(
        npc.spec.baseTopSpeedMs * (hasSlipstream ? 1.06 : 1.0),
        52,
        hasSlipstream ? maxCarTop * 1.06 : maxCarTop,
      );

      // Update pressure-mistake & defensive timers
      npc.defendLockTimer = Math.max(0, npc.defendLockTimer - safeDt);
      npc.brakeErrorCooldown = Math.max(0, npc.brakeErrorCooldown - safeDt);
      npc.brakeErrorTimer = Math.max(0, npc.brakeErrorTimer - safeDt);

      // Sample optimal racing-line curvature up to ~195m ahead with Sport-calibrated continuous braking
      let minEntrySpeed = effectiveTopSpeed;
      const alongSeg = (ctrl.pos.x - currWp.x) * currWp.tanX + (ctrl.pos.z - currWp.z) * currWp.tanZ;
      const maxCheckSteps = Math.round(195 / segLen);
      const maxLatGrip =
        ctrl.spec.peakLatAccel.sport *
        clamp(0.862 + (dynamicCornerSkill - 1.0) * 0.22, 0.855, 0.888);
      const baseComfortBrake = clamp(12.3 + (dynamicCornerSkill - 1.0) * 3.8, 12.0, 13.0);
      const comfortBrake = clamp(
        baseComfortBrake * (1 + (npc.spec.brakingBias - 1) * 0.28) * comfortBrakePaceMult,
        11.8,
        13.3,
      );
      const brakeDistMargin = 2.8 / npc.spec.brakingBias;
      for (let k = -1; k <= maxCheckSteps; k++) {
        const idx = (npc.trackIdx + k + n) % n;
        const effCurv = this.racingCurvs[idx];
        if (effCurv > 0.0022) {
          const radius = 1 / effCurv;
          const apexV = Math.sqrt(maxLatGrip * radius);
          const distAhead = Math.max(0, Math.max(0, k * segLen - alongSeg - segLen) - brakeDistMargin);
          const entryV = Math.sqrt(apexV * apexV + 2 * comfortBrake * distAhead);
          if (entryV < minEntrySpeed) minEntrySpeed = entryV;
        }
      }

      // Smooth lookahead corner strength from pre-smoothed signed curvature
      const nearEndStep = Math.max(2, Math.round(28 / segLen));
      let nearPeakSc = 0;
      for (let k = 0; k <= nearEndStep; k++) {
        const sc = this.signedCurvatures[(npc.trackIdx + k) % n];
        if (Math.abs(sc) > Math.abs(nearPeakSc)) nearPeakSc = sc;
      }

      const farStartStep = Math.max(nearEndStep - 1, Math.round(26 / segLen));
      const farEndStep = Math.max(farStartStep + 1, Math.round(72 / segLen));
      let farPeakSc = 0;
      for (let k = farStartStep; k <= farEndStep; k++) {
        const sc = this.signedCurvatures[(npc.trackIdx + k) % n];
        if (Math.abs(sc) > Math.abs(farPeakSc)) farPeakSc = sc;
      }

      const exitStartStep = Math.max(1, Math.round(4 / segLen));
      const exitEndStep = Math.max(exitStartStep + 1, Math.round(28 / segLen));
      let exitPeakSc = 0;
      for (let k = exitStartStep; k <= exitEndStep; k++) {
        const sc = this.signedCurvatures[(npc.trackIdx - k + n) % n];
        if (Math.abs(sc) > Math.abs(exitPeakSc)) exitPeakSc = sc;
      }

      const nearStrength = clamp((Math.abs(nearPeakSc) - 0.0022) / 0.0085, 0, 1);
      const farStrength = clamp((Math.abs(farPeakSc) - 0.0024) / 0.0090, 0, 1);
      const exitStrength = clamp((Math.abs(exitPeakSc) - 0.0028) / 0.0090, 0, 1);

      // Subtle pressure mistake (inverse to consistency): slight late-braking overshoot without wrecking
      if (
        !isLaunchPhase &&
        underDirectPressure &&
        npc.brakeErrorCooldown <= 0 &&
        nearStrength > 0.30 &&
        minEntrySpeed < ctrl.speed - 2.5 &&
        ctrl.speed > 26.0
      ) {
        npc.brakeErrorCooldown = 6.5;
        const mistakeChance = clamp((1.0 - npc.spec.consistency) * 1.8, 0.03, 0.22);
        if (Math.random() < mistakeChance) {
          npc.brakeErrorTimer = 1.25;
          npc.brakeErrorSeverity = 0.5 + Math.random() * 0.4;
          const cornerSign = Math.sign(Math.abs(nearPeakSc) > 0.0018 ? nearPeakSc : farPeakSc);
          npc.brakeErrorExitDir = cornerSign !== 0 ? -cornerSign : 0;
        }
      }

      if (npc.brakeErrorTimer > 0) {
        minEntrySpeed = Math.min(effectiveTopSpeed, minEntrySpeed + 1.2 * npc.brakeErrorSeverity);
      }

      // Compute continuous sub-waypoint lookahead target along the track first
      const exactIdx = (((npc.trackIdx + alongSeg / segLen + lookMeters / segLen) % n) + n) % n;
      const wpI0 = Math.floor(exactIdx) % n;
      const wpI1 = (wpI0 + 1) % n;
      const wpFrac = exactIdx - Math.floor(exactIdx);
      const wp0 = TRACK_WAYPOINTS[wpI0];
      const wp1 = TRACK_WAYPOINTS[wpI1];

      // Evaluate the precomputed optimal Outside-Inside-Outside racing line AT exactIdx (zero phase lag!)
      const rawRacingLane =
        this.racingLanes[wpI0] + (this.racingLanes[wpI1] - this.racingLanes[wpI0]) * wpFrac;
      const lookSignedCurv =
        this.signedCurvatures[wpI0] +
        (this.signedCurvatures[wpI1] - this.signedCurvatures[wpI0]) * wpFrac;

      // Aggressive late-brakers hug slightly closer to inside apex; exit drivers prioritize clean arc
      const diveInsideScale = 1.0 + clamp((npc.spec.brakingBias - 1.0) * 0.9, -0.04, 0.06);
      const modulatedRacingLane = clamp(rawRacingLane * diveInsideScale, -safeAsphaltLimit, safeAsphaltLimit);

      // Blend preferredLane gently only on straightaways; commit cleanly to racing line in corners
      const lineStrength = Math.max(nearStrength, farStrength, exitStrength);
      const oscFreq = 0.20 + (npc.spec.id % 3) * 0.05;
      const oscAmp = (0.04 + (1.0 - npc.spec.consistency) * 0.35) * (1.0 - lineStrength * 0.85);
      const microOscillation = Math.sin(this.raceElapsed * oscFreq + npc.spec.id) * oscAmp;
      const straightLane = clamp(npc.laneOffset * 0.55 + microOscillation, -safeAsphaltLimit, safeAsphaltLimit);
      const racingLineBlend = clamp(
        Math.max(lineStrength * 1.15, Math.abs(rawRacingLane) / 4.2, Math.abs(lookSignedCurv) / 0.004),
        0,
        1,
      );
      const naturalLineLane = clamp(
        straightLane * (1 - racingLineBlend) + modulatedRacingLane * racingLineBlend,
        -safeAsphaltLimit,
        safeAsphaltLimit,
      );

      // Single clean defensive inside move when player is < 14m behind a high-defensiveness NPC before braking
      const cornerApproachSc = Math.abs(nearPeakSc) > 0.0018 ? nearPeakSc : farPeakSc;
      const isApproachingBrakeZone =
        Math.abs(cornerApproachSc) > 0.0022 || minEntrySpeed < effectiveTopSpeed - 3.5;
      const playerSideOverlap = playerAhead > -3.8 && Math.abs(playerLatDiff) < 2.6;
      const playerClosingFast = playerPos.speed > ctrl.speed + 6.0 && playerAhead > -5.5;
      if (
        !isLaunchPhase &&
        npc.spec.defensiveness >= 0.65 &&
        playerAhead <= -2.0 &&
        playerAhead >= -14.0 &&
        Math.abs(playerLatDiff) < 5.0 &&
        isApproachingBrakeZone &&
        !playerSideOverlap &&
        !playerClosingFast &&
        npc.defendLockTimer <= 0
      ) {
        const insideDir = Math.sign(cornerApproachSc);
        if (insideDir !== 0) {
          npc.defendTargetLane = clamp(
            insideDir * (2.4 + npc.spec.defensiveness * 2.0),
            -Math.min(5.0, safeAsphaltLimit),
            Math.min(5.0, safeAsphaltLimit),
          );
          npc.defendLockTimer = 2.4;
        }
      }
      npc.defendBlend = damp(npc.defendBlend, npc.defendLockTimer > 0 ? 1 : 0, 2.8, safeDt);

      const targetWideExit =
        npc.brakeErrorTimer > 0 && npc.brakeErrorExitDir !== 0 && (exitStrength > 0.06 || nearStrength > 0.30)
          ? npc.brakeErrorExitDir * 0.55 * npc.brakeErrorSeverity
          : 0;
      npc.wideExitOffset = damp(npc.wideExitOffset, targetWideExit, 3.2, safeDt);

      const defendedLineLane =
        naturalLineLane + (npc.defendTargetLane - naturalLineLane) * npc.defendBlend * 0.72;
      const baseLineLane = clamp(defendedLineLane + npc.wideExitOffset, -safeAsphaltLimit, safeAsphaltLimit);

      // Clean, corner-safe overtaking (no extreme edge throws, no mid-corner zig-zagging)
      npc.avoidLockTimer = Math.max(0, npc.avoidLockTimer - safeDt);
      if (npc.avoidLockTimer <= 0) {
        npc.lockedPassLane = null;
      }
      let targetLaneCmd = baseLineLane;
      let nearestBlockingDist = 999;
      let blockingSpeed = effectiveTopSpeed;

      if (!isLaunchPhase) {
        let sideThreat = 0;
        let emergencySideAvoid = 0;
        let blockerIdx = -1;
        let closestBlockerAhead = 999;
        const inCornerOrBrake =
          Math.abs(nearPeakSc) > 0.0040 ||
          Math.abs(farPeakSc) > 0.0045 ||
          minEntrySpeed < ctrl.speed - 3.5;

        for (let k = 0; k < obsCount; k++) {
          const obs = this.obstaclesBuf[k];
          const absLat = Math.abs(obs.latDiff);

          if (obs.ahead >= -3.4 && obs.ahead <= 3.4 && absLat < 2.35) {
            const threat = (2.35 - absLat) / 1.05;
            if (threat > sideThreat) {
              sideThreat = threat;
              const pushSign = obs.latDiff >= 0 ? -1 : 1;
              emergencySideAvoid = pushSign * clamp(threat, 0, 1) * 1.15;
            }
          }

          const blkCheckDist = inCornerOrBrake || absLat < 1.85 ? 14.5 : 10.5;
          if (obs.ahead > 2.0 && obs.ahead <= blkCheckDist && absLat < 2.25 && obs.ahead < nearestBlockingDist) {
            nearestBlockingDist = obs.ahead;
            blockingSpeed = obs.speed;
          }

          if (
            obs.ahead > 3.6 &&
            obs.ahead <= 32.0 &&
            (absLat < 2.25 || Math.abs(obs.oLat - baseLineLane) < 2.0) &&
            (ctrl.speed >= obs.speed - 2.0 || obs.ahead < 15.0)
          ) {
            if (obs.ahead < closestBlockerAhead) {
              closestBlockerAhead = obs.ahead;
              blockerIdx = k;
            }
          }
        }

        // Release locked pass lane early when ahead clears OR upon entering corner braking zone
        if (npc.lockedPassLane !== null && ((blockerIdx < 0 && sideThreat < 0.15) || inCornerOrBrake)) {
          npc.avoidLockTimer = Math.min(npc.avoidLockTimer, 0.12);
        }

        if (blockerIdx >= 0) {
          const lead = this.obstaclesBuf[blockerIdx];
          let leftWall = -passSafeLimit - 0.8;
          let rightWall = passSafeLimit + 0.8;
          for (let m = 0; m < obsCount; m++) {
            if (m === blockerIdx) continue;
            const other = this.obstaclesBuf[m];
            if (other.ahead < -3.0 || other.ahead > 32.0) continue;
            if (other.oLat < lead.oLat - 0.35) {
              leftWall = Math.max(leftWall, other.oLat + 1.15);
            } else if (other.oLat > lead.oLat + 0.35) {
              rightWall = Math.min(rightWall, other.oLat - 1.15);
            }
          }

          const minCorridor = npc.spec.aggression >= 0.85 ? 2.55 : 2.80;
          const spaceLeft = Math.max(0, lead.oLat - 1.20 - leftWall);
          const spaceRight = Math.max(0, rightWall - (lead.oLat + 1.20));
          const canPassLeft = spaceLeft >= minCorridor && !inCornerOrBrake;
          const canPassRight = spaceRight >= minCorridor && !inCornerOrBrake;

          if (canPassLeft || canPassRight) {
            const pullOutDist = 17.5 - (npc.spec.aggression - 0.6) * 8.0;
            const waitForSlipstream =
              lead.ahead > pullOutDist && ctrl.speed < lead.speed + 2.5 && Math.abs(lead.latDiff) < 1.65;
            if (waitForSlipstream && nearStrength < 0.25 && Math.abs(lead.oLat) <= passSafeLimit) {
              // Tuck smoothly into the lead car's slipstream cone before pulling out to pass
              targetLaneCmd = clamp(lead.oLat, -passSafeLimit, passSafeLimit);
            } else if (!waitForSlipstream && npc.avoidLockTimer <= 0) {
              const leftLaneCand = clamp(
                Math.min(lead.oLat - 2.75, (leftWall + lead.oLat - 1.20) * 0.5),
                -passSafeLimit,
                passSafeLimit,
              );
              const rightLaneCand = clamp(
                Math.max(lead.oLat + 2.75, (rightWall + lead.oLat + 1.20) * 0.5),
                -passSafeLimit,
                passSafeLimit,
              );
              let passDir = 1;
              if (canPassLeft && !canPassRight) {
                passDir = -1;
              } else if (canPassRight && !canPassLeft) {
                passDir = 1;
              } else if (
                (hasSlipstream || npc.spec.aggression >= 0.86) &&
                (Math.abs(nearPeakSc) > 0.0022 || Math.abs(farPeakSc) > 0.0024)
              ) {
                const insideDir = Math.sign(Math.abs(nearPeakSc) > 0.0022 ? nearPeakSc : farPeakSc);
                passDir = insideDir !== 0 ? insideDir : lead.latDiff >= 0 ? -1 : 1;
              } else {
                passDir = Math.abs(leftLaneCand - currLat) <= Math.abs(rightLaneCand - currLat) ? -1 : 1;
              }

              const rawPassLane = passDir < 0 ? leftLaneCand : rightLaneCand;
              npc.lockedPassLane = clamp(
                clamp(rawPassLane, baseLineLane - 4.2, baseLineLane + 4.2),
                -passSafeLimit,
                passSafeLimit,
              );
              npc.avoidLockTimer = 1.30;
            }
          } else if (lead.ahead < nearestBlockingDist) {
            nearestBlockingDist = lead.ahead;
            blockingSpeed = lead.speed;
          }
        }

        if (npc.lockedPassLane !== null && npc.avoidLockTimer > 0) {
          targetLaneCmd = clamp(npc.lockedPassLane, -passSafeLimit, passSafeLimit);
        }

        if (sideThreat > 0.15) {
          const edgeScale =
            Math.sign(emergencySideAvoid) === Math.sign(currLat)
              ? clamp((passSafeLimit - Math.abs(currLat)) / 1.5, 0, 1)
              : 1.0;
          targetLaneCmd = clamp(currLat + emergencySideAvoid * edgeScale, -passSafeLimit, passSafeLimit);
          if (Math.abs(currLat) > passSafeLimit - 0.8 && Math.sign(emergencySideAvoid) === Math.sign(currLat)) {
            nearestBlockingDist = Math.min(nearestBlockingDist, 6.5);
            blockingSpeed = Math.min(blockingSpeed, ctrl.speed * 0.90);
          }
        }
      }

      npc.avoidOffset = damp(npc.avoidOffset, targetLaneCmd - baseLineLane, 3.6, safeDt);

      // Continuous target lane with asymptotic center-pull recovery (zero cross-track overshoot)
      const rawDesiredLane = isLaunchPhase
        ? npc.spec.preferredLane
        : npc.postReverseTimer > 0
          ? 0
          : baseLineLane + npc.avoidOffset;
      const edgeThreshold = onBridge ? 5.3 : 6.25;
      const excessLat = Math.max(0, Math.abs(currLat) - edgeThreshold);
      const centerPullWeight = clamp(excessLat / 1.25, 0, 0.85);
      const targetLane = clamp(
        rawDesiredLane * (1 - centerPullWeight),
        -safeAsphaltLimit,
        safeAsphaltLimit,
      );
      npc.smoothLane = damp(npc.smoothLane, targetLane, isLaunchPhase ? 8.0 : 5.2, safeDt);
      const desiredLane = npc.smoothLane;

      const aimCenterX = wp0.x + (wp1.x - wp0.x) * wpFrac;
      const aimCenterZ = wp0.z + (wp1.z - wp0.z) * wpFrac;
      const rawAimRx = wp0.rightX + (wp1.rightX - wp0.rightX) * wpFrac;
      const rawAimRz = wp0.rightZ + (wp1.rightZ - wp0.rightZ) * wpFrac;
      const aimRLen = Math.hypot(rawAimRx, rawAimRz) || 1;
      const aimX = aimCenterX + (rawAimRx / aimRLen) * desiredLane;
      const aimZ = aimCenterZ + (rawAimRz / aimRLen) * desiredLane;

      const dxAim = aimX - ctrl.pos.x;
      const dzAim = aimZ - ctrl.pos.z;
      const lookDist = Math.max(5.5, Math.hypot(dxAim, dzAim));
      const desiredYaw = Math.atan2(dxAim, dzAim);

      // Phase-lag-free heading (only minor slip blend when sliding hard so straights stay arrow-straight)
      const cmdVel = ctrl.getCommandedVelocity();
      const velSpeed = Math.hypot(cmdVel.vx, cmdVel.vz);
      const actualTravelYaw = velSpeed > 4.0 ? Math.atan2(cmdVel.vx, cmdVel.vz) : ctrl.yaw;
      const slipBlend = Math.abs(ctrl.slipAngleRad) > 0.12 ? 0.14 : 0.0;
      const travelBlendYaw = ctrl.yaw + wrapAngle(actualTravelYaw - ctrl.yaw) * slipBlend;
      const alpha = wrapAngle(desiredYaw - travelBlendYaw);
      const latCorrection =
        Math.abs(currLat) > (onBridge ? 5.0 : 5.9)
          ? -clamp((desiredLane - currLat) * 0.035, -0.15, 0.15)
          : 0;

      // Smooth Pure-Pursuit steering with slip-aware turn-in ceiling (never limits countersteering)
      let purePursuitSteerRad = Math.atan((2 * ctrl.spec.wheelbase * Math.sin(alpha)) / lookDist) * 1.08 + latCorrection;
      const absSlipRad = Math.abs(ctrl.slipAngleRad);
      if (absSpeed > 12.0 && (absSlipRad < 0.06 || Math.sign(purePursuitSteerRad) === Math.sign(ctrl.slipAngleRad))) {
        const gripRatio = 1.38 - clamp((absSlipRad - 0.08) / 0.12, 0, 1) * 0.36;
        const maxKinSteerRad = Math.atan(
          (gripRatio * ctrl.spec.peakLatAccel.sport * ctrl.spec.wheelbase) / (absSpeed * absSpeed),
        );
        if (Math.abs(purePursuitSteerRad) > maxKinSteerRad) {
          purePursuitSteerRad = Math.sign(purePursuitSteerRad) * maxKinSteerRad;
        }
      }
      const oversteerCounter =
        absSlipRad > 0.25 && Math.sign(ctrl.slipAngleRad) !== Math.sign(alpha)
          ? -Math.sign(ctrl.slipAngleRad) * (absSlipRad - 0.25) * 0.30
          : 0;
      const desiredSteerRad = purePursuitSteerRad + oversteerCounter;

      const maxSteerRad = ctrl.spec.maxSteerDeg * DEG2RAD;
      const baseSteerSpeedFactor = 0.60 + 0.40 * Math.exp(-absSpeed / 35.5);
      const brakeT = clamp((npc.lastInput.brake - 0.08) / 0.57, 0, 1);
      const brakeTurnAuthority =
        npc.lastInput.brake > 0.08 && ctrl.speed > 2.0
          ? 0.68 + 0.16 * (brakeT * brakeT * (3 - 2 * brakeT))
          : 0;
      const steerSpeedFactor = Math.max(baseSteerSpeedFactor, brakeTurnAuthority);
      const shapedTarget = clamp(desiredSteerRad / Math.max(0.05, maxSteerRad * steerSpeedFactor), -1, 1);
      const absShaped = Math.abs(shapedTarget);
      const invQuadMag = (Math.sqrt(0.38 * 0.38 + 4 * 0.62 * absShaped) - 0.38) / (2 * 0.62);
      const targetSteerInput = Math.sign(shapedTarget) * clamp(invQuadMag, 0, 1);
      const steerInput = damp(npc.lastInput.steerInput, targetSteerInput, 14.0, safeDt);

      let npcInput: CarInputState;
      if (!raceStarted) {
        npc.stuckTimer = 0;
        npc.reverseTimer = 0;
        npc.postReverseTimer = 0;
        npcInput = {
          throttle: 0,
          brake: 0,
          steerInput: 0,
          handbrake: true,
          revBlip: false,
        };
      } else {
        if (this.raceElapsed > 3.0 && absSpeed < 2.2 && npc.reverseTimer <= 0) {
          npc.stuckTimer += safeDt;
          if (npc.stuckTimer > 1.2) {
            const fwdX = Math.sin(ctrl.yaw);
            const fwdZ = Math.cos(ctrl.yaw);
            const carRightX = fwdZ;
            const carRightZ = -fwdX;
            let blockedAhead = false;
            let blockedBehind = false;

            const checkCarBlockage = (ox: number, oz: number) => {
              const dx = ox - ctrl.pos.x;
              const dz = oz - ctrl.pos.z;
              const carAhead = dx * fwdX + dz * fwdZ;
              const carLat = dx * carRightX + dz * carRightZ;
              if (Math.abs(carLat) < 2.6) {
                if (carAhead > 0.3 && carAhead < 6.0) blockedAhead = true;
                if (carAhead < -0.3 && carAhead > -6.0) blockedBehind = true;
              }
            };
            checkCarBlockage(playerPos.x, playerPos.z);
            for (let j = 0; j < this.npcs.length; j++) {
              if (i !== j) {
                checkCarBlockage(this.npcs[j].controller.pos.x, this.npcs[j].controller.pos.z);
              }
            }

            if (Math.abs(currLat) > 6.6) {
              const frontLat =
                (ctrl.pos.x + fwdX * 3.5 - currWp.x) * currWp.rightX +
                (ctrl.pos.z + fwdZ * 3.5 - currWp.z) * currWp.rightZ;
              const rearLat =
                (ctrl.pos.x - fwdX * 3.5 - currWp.x) * currWp.rightX +
                (ctrl.pos.z - fwdZ * 3.5 - currWp.z) * currWp.rightZ;
              if (Math.abs(frontLat) > Math.abs(currLat) + 0.25) blockedAhead = true;
              if (Math.abs(rearLat) > Math.abs(currLat) + 0.25) blockedBehind = true;
            }

            npc.stuckTimer = 0;
            if (blockedBehind && !blockedAhead) {
              npc.postReverseTimer = 0.6;
            } else {
              npc.reverseTimer = 0.85;
            }
          }
        } else {
          npc.stuckTimer = Math.max(0, npc.stuckTimer - safeDt * 2.0);
        }

        if (npc.reverseTimer > 0) {
          npc.reverseTimer = Math.max(0, npc.reverseTimer - safeDt);
          if (npc.reverseTimer === 0) {
            npc.postReverseTimer = 0.6;
          }
          const wpYaw = Math.atan2(currWp.tanX, currWp.tanZ);
          const wallSide = Math.abs(currLat) > 0.8 ? Math.sign(currLat) : 0;
          const targetReverseYaw = wpYaw - wallSide * 0.42;
          const revYawErr = wrapAngle(targetReverseYaw - ctrl.yaw);
          const reverseSteer =
            Math.abs(revYawErr) > 0.04 ? clamp(-revYawErr * 2.6, -1, 1) : 0;
          npcInput = {
            throttle: 0,
            brake: 0.9,
            steerInput: reverseSteer,
            handbrake: false,
            revBlip: false,
          };
        } else if (npc.postReverseTimer > 0) {
          npc.postReverseTimer = Math.max(0, npc.postReverseTimer - safeDt);
          npcInput = {
            throttle: 0.65,
            brake: 0,
            steerInput,
            handbrake: false,
            revBlip: false,
          };
        } else {
          let goalV = Math.max(14.0, Math.min(effectiveTopSpeed, minEntrySpeed));
          if (!isLaunchPhase && nearestBlockingDist < 16.0 && ctrl.speed > blockingSpeed + 0.3) {
            const gapRatio = clamp((nearestBlockingDist - 6.8) / 9.2, 0, 1);
            const trafficCap = Math.max(14.0, blockingSpeed * (0.78 + 0.22 * gapRatio));
            goalV = Math.min(goalV, trafficCap);
          }
          // Trim speed gently only if drifting beyond the +/-6.2m racing asphalt edge
          if (nearStrength > 0.25 && Math.sign(currLat) === -Math.sign(nearPeakSc) && Math.abs(currLat) > 6.1) {
            goalV *= clamp(1.0 - (Math.abs(currLat) - 6.1) * 0.08, 0.84, 1.0);
          }
          if (Math.abs(currLat) > 6.6) {
            goalV *= clamp(1.0 - (Math.abs(currLat) - 6.6) * 0.14, 0.65, 0.96);
          }

          const speedDiff = goalV - ctrl.speed;
          let throttle = 0;
          let brake = 0;
          const exitThrottleBoost =
            npc.spec.brakingBias < 1.0 && exitStrength > 0.15 && nearStrength < 0.45 && leaderEaseNorm <= 0
              ? (1.0 - npc.spec.brakingBias) * 1.5
              : 0;
          const slipBoost = hasSlipstream && speedDiff > 0.2 ? 0.15 : 0;
          if (speedDiff >= (hasSlipstream ? 0.25 : 0.30)) {
            throttle = 1.0;
          } else if (speedDiff >= -0.15) {
            const t = (speedDiff + 0.15) / 0.45;
            throttle = clamp(0.72 + slipBoost + exitThrottleBoost + t * 0.28, 0.72, 1.0);
          } else if (speedDiff >= -0.55) {
            const t = (speedDiff + 0.55) / 0.40;
            throttle = clamp(t * 0.35, 0, 0.35);
          } else {
            const brakeErrorPenalty = npc.brakeErrorTimer > 0.9 ? 0.90 : 1.0;
            const rawBrake = clamp((-speedDiff - 0.40) / 2.2, 0.12, 1.0) * brakeErrorPenalty;
            brake = damp(npc.lastInput.brake, rawBrake, 14.0, safeDt);
          }

          // Two-tier exit traction control: avoid Sport lowGearPowerSlide spinout while keeping crisp corner exit
          if (absSlipRad > 0.068 && throttle > 0.3) {
            const slipExcess = clamp((absSlipRad - 0.068) / 0.10, 0, 1);
            const exitCapBonus = (npc.spec.consistency - 0.88) * 0.40;
            const maxAllowedThrottle = clamp(0.74 + exitCapBonus - slipExcess * 0.34, 0.40, 0.74);
            throttle = Math.min(throttle, maxAllowedThrottle);
          } else if (absSpeed < 24.5 && Math.abs(steerInput) > 0.26 && absSlipRad > 0.042 && throttle > 0.74) {
            throttle = 0.74;
          }

          // Leaders ease up to -7% on corner exits if player crashes and falls far behind (progDiff < -0.08)
          if (leaderEaseNorm > 0 && exitStrength > 0.08 && nearStrength < 0.5 && throttle > 0) {
            const exitEaseWeight = leaderEaseNorm * clamp((exitStrength - 0.08) / 0.35, 0, 1);
            throttle = clamp(throttle * (1.0 - exitEaseWeight * 0.07), 0, 1);
          }

          npcInput = {
            throttle,
            brake,
            steerInput,
            handbrake: false,
            revBlip: false,
            slipstreamDraft: hasSlipstream ? 1.0 : 0,
          };
        }
      }

      const activeFlags = hasSlipstream ? NPC_SLIPSTREAM_FLAGS : NPC_FLAGS;
      npc.lastInput = npcInput;
      ctrl.prePhysicsStep(safeDt, npcInput, activeFlags);
    }
  }

  public postPhysicsSync(dt: number) {
    const safeDt = Math.min(dt, 0.05);
    const n = TRACK_WAYPOINTS.length;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const ctrl = npc.controller;
      const activeFlags = npc.slipstreamTimer > 0 ? NPC_SLIPSTREAM_FLAGS : NPC_FLAGS;
      const telemetry = ctrl.postPhysicsSync(safeDt, npc.lastInput, activeFlags, this.isSoftwareGl);
      npc.lastRpm = telemetry.rpm;
      npc.backfireCooldown = Math.max(0, npc.backfireCooldown - safeDt);
      const npcShiftPop =
        (telemetry.gear > npc.lastGear && npc.lastInput.throttle > 0.32) ||
        (telemetry.gear > 0 && npc.lastGear > 0 && telemetry.gear < npc.lastGear && telemetry.rpm > 2800);
      const npcLiftPop =
        npc.prevThrottle > 0.42 &&
        npc.lastInput.throttle <= 0.14 &&
        telemetry.rpm > 3700 &&
        npc.backfireCooldown <= 0;
      if (npcShiftPop || npcLiftPop) {
        npc.heatBurst = 1.0;
        npc.backfireCooldown = 0.25;
      } else {
        npc.heatBurst = Math.max(0, npc.heatBurst - safeDt * 3.8);
      }
      npc.prevThrottle = npc.lastInput.throttle;
      npc.lastGear = telemetry.gear;

      const groundDeltaY = driveSurfaceHeightAt(ctrl.pos.x, ctrl.pos.z).y - ctrl.rig.root.position.y;
      npc.blobShadow.position.y = Math.max(-0.08, groundDeltaY + 0.02);

      npc.trackIdx = findNearestWaypointIdx(ctrl.pos.x, ctrl.pos.z, npc.trackIdx);
      const rawU = (npc.trackIdx / n - FINISH_T + 1) % 1;
      if (npc.prevLapProgress > 0.9 && rawU < 0.15 && npc.checkpointMask === 0b111) {
        npc.completedLaps += 1;
        npc.checkpointMask = 0;
      } else if (npc.completedLaps === 0 && npc.prevLapProgress > 0.9 && rawU < 0.15) {
        npc.checkpointMask = 0;
      }
      if (rawU >= 0.2 && rawU < 0.45) npc.checkpointMask |= 0b001;
      if (rawU >= 0.45 && rawU < 0.7 && (npc.checkpointMask & 0b001)) npc.checkpointMask |= 0b010;
      if (rawU >= 0.7 && (npc.checkpointMask & 0b010)) npc.checkpointMask |= 0b100;

      npc.lapProgress =
        npc.completedLaps === 0 && npc.checkpointMask === 0 && rawU > 0.9 ? rawU - 1 : rawU;
      npc.prevLapProgress = rawU;
    }
  }

  public getExhaustSources(): ExhaustVehicleSource[] {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const ctrl = n.controller;
      const absSpd = Math.abs(ctrl.speed);
      const slipRatio = absSpd > 2.5 ? ctrl.slipRatio : 0;
      const driftFactor =
        slipRatio > 0.25 ? clamp((slipRatio - 0.25) / 0.65, 0.15, 1) : 0;
      const rpmNorm = clamp((n.lastRpm - 750) / 5750, 0.05, 1.0);
      let entry = this.exhaustSourcesBuf[i];
      if (!entry) {
        entry = {
          id: `npc_${n.spec.id}`,
          bodyShell: ctrl.rig.bodyShell,
          root: ctrl.rig.root,
          speed: ctrl.speed,
          rpmNorm,
          throttle: n.lastInput.throttle,
          driftFactor,
          slipRatio,
          wheelspinSlip: ctrl.wheelspinSlip,
          heatBurst: n.heatBurst,
          isPlayer: false,
          exhaustTipOffsets: ctrl.spec.exhaustTips,
          rearTireOffsets: ctrl.spec.rearTireSmokeOffsets,
        };
        this.exhaustSourcesBuf[i] = entry;
      } else {
        entry.speed = ctrl.speed;
        entry.rpmNorm = rpmNorm;
        entry.throttle = n.lastInput.throttle;
        entry.driftFactor = driftFactor;
        entry.slipRatio = slipRatio;
        entry.wheelspinSlip = ctrl.wheelspinSlip;
        entry.heatBurst = n.heatBurst;
      }
    }
    this.exhaustSourcesBuf.length = this.npcs.length;
    return this.exhaustSourcesBuf;
  }

  public getSkidSources(): SkidVehicleSource[] {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const ctrl = n.controller;
      let entry = this.skidSourcesBuf[i];
      if (!entry) {
        entry = {
          id: `npc_${n.spec.id}`,
          root: ctrl.rig.root,
          speed: ctrl.speed,
          slipRatio: ctrl.slipRatio,
          brake: n.lastInput.brake,
          handbrake: n.lastInput.handbrake,
          isPlayer: false,
          tireWidth: ctrl.spec.rearHalfTireW * 2,
          rearTireOffsets: ctrl.spec.rearTireSmokeOffsets,
        };
        this.skidSourcesBuf[i] = entry;
      } else {
        entry.speed = ctrl.speed;
        entry.slipRatio = ctrl.slipRatio;
        entry.brake = n.lastInput.brake;
        entry.handbrake = n.lastInput.handbrake;
      }
    }
    this.skidSourcesBuf.length = this.npcs.length;
    return this.skidSourcesBuf;
  }

  public getPendingSparks(): CollisionSparkEvent[] {
    let count = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const sp = this.npcs[i].controller.pendingSpark;
      if (sp.active) {
        this.sparkEventsBuf[count++] = sp;
      }
    }
    this.sparkEventsBuf.length = count;
    return this.sparkEventsBuf;
  }

  public getDestructibleColliders(): DestructibleVehicleCollider[] {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const ctrl = n.controller;
      const cmdVel = ctrl.getCommandedVelocity();
      let entry = this.destructibleCollidersBuf[i];
      if (!entry) {
        entry = {
          id: n.spec.id,
          x: ctrl.pos.x,
          z: ctrl.pos.z,
          prevX: n.prevX,
          prevZ: n.prevZ,
          yaw: ctrl.yaw,
          speed: ctrl.speed,
          vx: cmdVel.vx,
          vz: cmdVel.vz,
        };
        this.destructibleCollidersBuf[i] = entry;
      } else {
        entry.x = ctrl.pos.x;
        entry.z = ctrl.pos.z;
        entry.prevX = n.prevX;
        entry.prevZ = n.prevZ;
        entry.yaw = ctrl.yaw;
        entry.speed = ctrl.speed;
        entry.vx = cmdVel.vx;
        entry.vz = cmdVel.vz;
      }
    }
    this.destructibleCollidersBuf.length = this.npcs.length;
    return this.destructibleCollidersBuf;
  }

  public applyPropSlowdown(
    npcId: number,
    speedFactor: number,
    flatLossMs: number,
    lateralOffsetNorm = 0,
    joltStrength = 0.6,
  ) {
    const npc = this.npcs.find((n) => n.spec.id === npcId);
    if (!npc) return;
    npc.controller.applyPropImpact(speedFactor, flatLossMs, lateralOffsetNorm, joltStrength);
  }

  public getPlayerSlipstreamDraft(
    x: number,
    z: number,
    wpIdxHint: number,
    speedMs: number,
  ): number {
    if (speedMs < 12.0 || this.npcs.length === 0) return 0;
    const idx = findNearestWaypointIdx(x, z, wpIdxHint);
    const wp = TRACK_WAYPOINTS[idx];
    let bestDraft = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const npcPos = this.npcs[i].controller.pos;
      const dx = npcPos.x - x;
      const dz = npcPos.z - z;
      const ahead = dx * wp.tanX + dz * wp.tanZ;
      const latDiff = Math.abs(dx * wp.rightX + dz * wp.rightZ);
      if (ahead >= 3.5 && ahead <= 28.0 && latDiff < 2.2) {
        const distFactor = ahead <= 16.0 ? 1.0 : clamp(1.0 - (ahead - 16.0) / 12.0, 0.25, 1.0);
        const latFactor = clamp(1.0 - latDiff / 2.2, 0.25, 1.0);
        const speedFactor = clamp((speedMs - 12.0) / 16.0, 0.35, 1.0);
        const draft = distFactor * latFactor * speedFactor;
        if (draft > bestDraft) bestDraft = draft;
      }
    }
    return bestDraft;
  }

  public getTelemetryDots(): NpcTelemetryDot[] {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const totalProgress = n.completedLaps + n.lapProgress;
      let entry = this.telemetryDotsBuf[i];
      if (!entry) {
        entry = {
          id: n.spec.id,
          name: n.spec.name,
          colorHex: n.spec.cssHex,
          posX: n.controller.pos.x,
          posZ: n.controller.pos.z,
          yawRad: n.controller.yaw,
          totalProgress,
        };
        this.telemetryDotsBuf[i] = entry;
      } else {
        entry.posX = n.controller.pos.x;
        entry.posZ = n.controller.pos.z;
        entry.yawRad = n.controller.yaw;
        entry.totalProgress = totalProgress;
      }
    }
    this.telemetryDotsBuf.length = this.npcs.length;
    return this.telemetryDotsBuf;
  }

  public getAudioSources(): NpcAudioSource[] {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const ctrl = n.controller;
      const cmdVel = ctrl.getCommandedVelocity();
      let entry = this.audioSourcesBuf[i];
      if (!entry) {
        entry = {
          id: n.spec.id,
          posX: ctrl.pos.x,
          posY: ctrl.pos.y,
          posZ: ctrl.pos.z,
          vx: cmdVel.vx,
          vz: cmdVel.vz,
          rpm: n.lastRpm,
          throttle: n.lastInput.throttle,
        };
        this.audioSourcesBuf[i] = entry;
      } else {
        entry.posX = ctrl.pos.x;
        entry.posY = ctrl.pos.y;
        entry.posZ = ctrl.pos.z;
        entry.vx = cmdVel.vx;
        entry.vz = cmdVel.vz;
        entry.rpm = n.lastRpm;
        entry.throttle = n.lastInput.throttle;
      }
    }
    this.audioSourcesBuf.length = this.npcs.length;
    return this.audioSourcesBuf;
  }

  public dispose() {
    for (const npc of this.npcs) {
      npc.blobShadow.dispose();
      npc.controller.dispose();
    }
    this.npcs = [];
    this.exhaustSourcesBuf = [];
    this.skidSourcesBuf = [];
    this.sparkEventsBuf = [];
    this.destructibleCollidersBuf = [];
    this.telemetryDotsBuf = [];
    this.audioSourcesBuf = [];
  }
}
