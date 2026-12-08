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
import type { DestructibleVehicleCollider } from './destructibleProps';
import type { ExhaustVehicleSource } from './exhaustSmoke';
import {
  driveSurfaceHeightAt,
  findNearestWaypointIdx,
  FINISH_T,
  getCircuitLength,
  getTrackProgressFromXZ,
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
}

const NPC_SPECS: NpcSpec[] = [
  {
    id: 1,
    name: 'Vortex #17',
    cssHex: '#f97316',
    startX: -3.0,
    startZ: 14.5,
    baseTopSpeedMs: 63.5,
    cornerSkill: 1.08,
    preferredLane: 2.3, // +right = -X side (matches startX -3.0, zero crossing!)
  },
  {
    id: 2,
    name: 'Plum Fury #44',
    cssHex: '#a855f7',
    startX: 3.0,
    startZ: 9.5,
    baseTopSpeedMs: 62.0,
    cornerSkill: 1.05,
    preferredLane: -2.3, // -right = +X side (matches startX +3.0, zero crossing!)
  },
  {
    id: 3,
    name: 'Venom #08',
    cssHex: '#84cc16',
    startX: -3.0,
    startZ: -6.5,
    baseTopSpeedMs: 60.5,
    cornerSkill: 1.02,
    preferredLane: 2.0, // +right = -X side (matches startX -3.0, zero crossing!)
  },
  {
    id: 4,
    name: 'Cobalt #23',
    cssHex: '#3b82f6',
    startX: 3.0,
    startZ: -11.5,
    baseTopSpeedMs: 59.0,
    cornerSkill: 0.99,
    preferredLane: -2.0, // -right = +X side (matches startX +3.0, zero crossing!)
  },
];

const DEG2RAD = Math.PI / 180;

const NPC_FLAGS: CarControlFlags = {
  doorsOpen: false,
  headlightsOn: true,
  hazardsOn: false,
  transmissionMode: 'auto',
  driveMode: 'normal',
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
  apexBias: number;
  avoidOffset: number;
  avoidLockTimer: number;
  lockedAvoidOffset: number;
  slipstreamTimer: number;
  completedLaps: number;
  lapProgress: number;
  prevLapProgress: number;
  checkpointMask: number;
  lastInput: CarInputState;
  lastRpm: number;
  lastGear: number;
  heatBurst: number;
  stuckTimer: number;
  reverseTimer: number;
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
  private destructibleCollidersBuf: DestructibleVehicleCollider[] = [];
  private telemetryDotsBuf: NpcTelemetryDot[] = [];
  private audioSourcesBuf: NpcAudioSource[] = [];
  private obstaclesBuf: ObstacleSample[] = Array.from({ length: 6 }, () => ({
    ahead: 0,
    latDiff: 0,
    oLat: 0,
    speed: 0,
  }));
  private readonly totalLen = getCircuitLength();
  private readonly signedCurvatures: number[];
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
    const n = TRACK_WAYPOINTS.length;
    const segLen = this.totalLen / n;
    this.signedCurvatures = new Array(n);
    for (let i = 0; i < n; i++) {
      const w = TRACK_WAYPOINTS[i];
      const prev = TRACK_WAYPOINTS[(i - 1 + n) % n];
      const next = TRACK_WAYPOINTS[(i + 1) % n];
      this.signedCurvatures[i] =
        ((next.tanX - prev.tanX) * w.rightX + (next.tanZ - prev.tanZ) * w.rightZ) / (2 * segLen);
    }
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
            tl.albedoColor = Color3.FromHexString('#4a0602');
            tl.emissiveColor = Color3.FromHexString('#ff2a00');
            tl.emissiveIntensity = 1.6;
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
        apexBias: 0,
        avoidOffset: 0,
        avoidLockTimer: 0,
        lockedAvoidOffset: 0,
        slipstreamTimer: 0,
        completedLaps: 0,
        lapProgress: startInfo.progress > 0.85 ? startInfo.progress - 1 : startInfo.progress,
        prevLapProgress: startInfo.progress,
        checkpointMask: 0,
        lastInput: idleInput,
        lastRpm: 840,
        lastGear: 1,
        heatBurst: 0,
        stuckTimer: 0,
        reverseTimer: 0,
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
      npc.apexBias = 0;
      npc.avoidOffset = 0;
      npc.avoidLockTimer = 0;
      npc.lockedAvoidOffset = 0;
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
      npc.heatBurst = 0;
      npc.stuckTimer = 0;
      npc.reverseTimer = 0;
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

    const isLaunchPhase = raceStarted && this.raceElapsed < 3.6;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const ctrl = npc.controller;
      npc.prevX = ctrl.pos.x;
      npc.prevZ = ctrl.pos.z;

      // Competitive pace adjustment (catch-up when trailing, steady pace when ahead)
      const npcTotalProg = npc.completedLaps + npc.lapProgress;
      const progDiff = this.playerTotalProgress - npcTotalProg;
      const paceMult =
        this.raceElapsed > 3.0
          ? progDiff > 0.01
            ? 1.0 + clamp((progDiff - 0.01) * 2.8, 0, 0.16)
            : progDiff < -0.06
              ? 1.0 - clamp((-progDiff - 0.06) * 0.6, 0, 0.03)
              : 1.0
          : 1.0;

      npc.trackIdx = findNearestWaypointIdx(ctrl.pos.x, ctrl.pos.z, npc.trackIdx);
      const currWp = TRACK_WAYPOINTS[npc.trackIdx];
      const currLat = (ctrl.pos.x - currWp.x) * currWp.rightX + (ctrl.pos.z - currWp.z) * currWp.rightZ;

      // Emergency failsafe ONLY if a car physically clips outside the perimeter barriers (> 11.5 m normal track)
      const inPitZone = Math.abs(ctrl.pos.x) < 35 && ctrl.pos.z > -62 && ctrl.pos.z < 68;
      const maxBarrierLat = inPitZone ? 33.5 : 14.8;
      if (Math.abs(currLat) > maxBarrierLat) {
        const safeLat = inPitZone ? 31.0 : 12.6;
        const clampedLat = clamp(currLat, -safeLat, safeLat);
        const wpYaw = Math.atan2(currWp.tanX, currWp.tanZ);
        const yDiff = wrapAngle(wpYaw - ctrl.yaw);
        ctrl.syncExternalPose(
          currWp.x + currWp.rightX * clampedLat,
          currWp.z + currWp.rightZ * clampedLat,
          ctrl.yaw + yDiff * 0.45,
          0.72,
        );
      }

      const absSpeed = Math.abs(ctrl.speed);
      const baseLookMeters = isLaunchPhase ? 12.0 : clamp(6.8 + absSpeed * 0.22, 6.8, 19.5);
      const lookMeters = Math.abs(currLat) > 6.6 ? clamp(baseLookMeters * 0.65, 5.5, 11.5) : baseLookMeters;
      const lookSteps = Math.max(1, Math.round(lookMeters / segLen));
      const targetWp = TRACK_WAYPOINTS[(npc.trackIdx + lookSteps) % n];

      // Sample nearby traffic & slipstream alignment in track coordinates
      let obsCount = 0;
      let inSlipstreamNow = false;
      const sampleObstacleCar = (ox: number, oz: number, oSpeed: number) => {
        const dx = ox - ctrl.pos.x;
        const dz = oz - ctrl.pos.z;
        const ahead = dx * currWp.tanX + dz * currWp.tanZ;
        const latDiff = dx * currWp.rightX + dz * currWp.rightZ;
        if (ahead >= -4.5 && ahead <= 34.0) {
          const slot = this.obstaclesBuf[obsCount++];
          slot.ahead = ahead;
          slot.latDiff = latDiff;
          slot.oLat = currLat + latDiff;
          slot.speed = oSpeed;
        }
        if (!isLaunchPhase && ahead >= 4.0 && ahead <= 22.0 && Math.abs(latDiff) < 1.35 && ctrl.speed > 18.0) {
          inSlipstreamNow = true;
        }
      };

      sampleObstacleCar(playerPos.x, playerPos.z, playerPos.speed);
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
      const maxCarTop = ctrl.spec.gearMaxSpeeds[ctrl.spec.gearMaxSpeeds.length - 1];
      const effectiveTopSpeed = clamp(
        npc.spec.baseTopSpeedMs * paceMult * (hasSlipstream ? 1.06 : 1.0),
        48,
        hasSlipstream ? maxCarTop * 1.06 : maxCarTop,
      );

      // Sample every upcoming waypoint up to ~125m ahead with true car braking & lateral grip
      let minEntrySpeed = effectiveTopSpeed;
      const maxCheckSteps = Math.round(125 / segLen);
      const maxLatGrip =
        ctrl.spec.peakLatAccel.normal *
        (0.93 + (npc.spec.cornerSkill - 0.99) * 0.72) *
        Math.min(1.05, paceMult);
      const comfortBrake = clamp(11.8 + (npc.spec.cornerSkill - 0.98) * 10.5, 11.8, 13.2);
      for (let k = 1; k <= maxCheckSteps; k++) {
        const w = TRACK_WAYPOINTS[(npc.trackIdx + k) % n];
        if (w.curvature > 0.0022) {
          const radius = 1 / w.curvature;
          const apexV = Math.sqrt(maxLatGrip * radius);
          const distAhead = Math.max(0, (k - 1) * segLen - 4.0);
          const entryV = Math.sqrt(apexV * apexV + 2 * comfortBrake * distAhead);
          if (entryV < minEntrySpeed) minEntrySpeed = entryV;
        }
      }

      // True Outside-Inside-Outside racing line:
      // 1) Pre-corner approach (35m - 75m ahead): swing wide to outside (+/-5.2 m)
      // 2) Corner entry & apex (0m - 30m ahead): cut aggressively to inside apex (-/+5.8 m)
      // 3) Corner exit (-30m - -4m behind): let the car naturally track out to outside edge
      const nearEndStep = Math.max(2, Math.round(30 / segLen));
      let nearPeakSc = 0;
      for (let k = 0; k <= nearEndStep; k++) {
        const sc = this.signedCurvatures[(npc.trackIdx + k) % n];
        if (Math.abs(sc) > Math.abs(nearPeakSc)) nearPeakSc = sc;
      }

      const farStartStep = Math.max(nearEndStep + 1, Math.round(35 / segLen));
      const farEndStep = Math.max(farStartStep + 1, Math.round(80 / segLen));
      let farPeakSc = 0;
      for (let k = farStartStep; k <= farEndStep; k++) {
        const dist = k * segLen;
        const taper = dist > 65 ? clamp(1 - (dist - 65) / 20, 0, 1) : 1;
        const wsc = this.signedCurvatures[(npc.trackIdx + k) % n] * taper;
        if (Math.abs(wsc) > Math.abs(farPeakSc)) farPeakSc = wsc;
      }

      const exitStartStep = Math.max(1, Math.round(4 / segLen));
      const exitEndStep = Math.max(exitStartStep + 1, Math.round(32 / segLen));
      let exitPeakSc = 0;
      for (let k = exitStartStep; k <= exitEndStep; k++) {
        const sc = this.signedCurvatures[(npc.trackIdx - k + n) % n];
        if (Math.abs(sc) > Math.abs(exitPeakSc)) exitPeakSc = sc;
      }

      const nearStrength = clamp((Math.abs(nearPeakSc) - 0.0022) / 0.0085, 0, 1);
      const farStrength = clamp((Math.abs(farPeakSc) - 0.0024) / 0.0090, 0, 1);
      const exitStrength = clamp((Math.abs(exitPeakSc) - 0.0030) / 0.0095, 0, 1);

      const insideTarget = Math.sign(nearPeakSc) * nearStrength * 5.8;
      const outsideTarget = -Math.sign(farPeakSc) * farStrength * 5.2;
      const exitTarget = -Math.sign(exitPeakSc) * exitStrength * 5.2;

      const exitWeight = exitStrength * (1 - farStrength * 0.72);
      const outerWeightSum = farStrength + exitWeight;
      const outerTarget =
        outerWeightSum > 1e-4 ? (outsideTarget * farStrength + exitTarget * exitWeight) / outerWeightSum : 0;
      const targetApexBias = outerTarget + (insideTarget - outerTarget) * nearStrength;
      npc.apexBias = damp(npc.apexBias, targetApexBias, 5.8, safeDt);

      const lineStrength = Math.max(nearStrength, farStrength, exitStrength);
      const laneBlend = 0.60 - 0.45 * lineStrength;
      const baseLineLane = clamp(npc.laneOffset * laneBlend + npc.apexBias, -6.2, 6.2);

      // Intelligent overtaking & full-track corridor evaluation (-6.2 m to +6.2 m, up to 32 m ahead)
      npc.avoidLockTimer = Math.max(0, npc.avoidLockTimer - safeDt);
      let targetAvoid = npc.avoidLockTimer > 0 ? npc.lockedAvoidOffset : 0;
      let nearestBlockingDist = 999;
      let blockingSpeed = effectiveTopSpeed;

      if (!isLaunchPhase) {
        let sideThreat = 0;
        let emergencySideAvoid = 0;
        let blockerIdx = -1;
        let closestBlockerAhead = 999;

        for (let k = 0; k < obsCount; k++) {
          const obs = this.obstaclesBuf[k];
          const absLat = Math.abs(obs.latDiff);

          // Immediate side-by-side contact avoidance
          if (obs.ahead >= -3.6 && obs.ahead <= 3.6 && absLat < 2.8) {
            const threat = 2.8 - absLat;
            if (threat > sideThreat) {
              sideThreat = threat;
              const pushSign = obs.latDiff >= 0 ? -1 : 1;
              emergencySideAvoid = pushSign * 2.0;
            }
          }

          // Identify closest blocking car ahead within 32 m of our driving path
          if (
            obs.ahead > 3.6 &&
            obs.ahead <= 32.0 &&
            (absLat < 2.45 || Math.abs(obs.oLat - baseLineLane) < 2.35) &&
            (ctrl.speed >= obs.speed - 3.5 || obs.ahead < 15.0)
          ) {
            if (obs.ahead < closestBlockerAhead) {
              closestBlockerAhead = obs.ahead;
              blockerIdx = k;
            }
          }
        }

        if (blockerIdx >= 0) {
          const lead = this.obstaclesBuf[blockerIdx];
          let leftWall = -6.2;
          let rightWall = 6.2;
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

          const spaceLeft = Math.max(0, lead.oLat - 1.15 - leftWall);
          const spaceRight = Math.max(0, rightWall - (lead.oLat + 1.15));
          const canPassLeft = spaceLeft >= 2.8;
          const canPassRight = spaceRight >= 2.8;

          if (canPassLeft || canPassRight) {
            // Clear physical corridor available: commit overtake without unnecessary braking.
            // For near-equal-speed cars 17-32m ahead, ride the slipstream until <=17m to build +6% tow speed before pulling out.
            const waitForSlipstream =
              lead.ahead > 17.0 && ctrl.speed < lead.speed + 2.2 && Math.abs(lead.latDiff) < 1.35;
            if (!waitForSlipstream && npc.avoidLockTimer <= 0) {
              let passDir = 1;
              if (canPassLeft && !canPassRight) {
                passDir = -1;
              } else if (canPassRight && !canPassLeft) {
                passDir = 1;
              } else if (Math.abs(spaceLeft - spaceRight) > 0.6) {
                passDir = spaceLeft > spaceRight ? -1 : 1;
              } else if (hasSlipstream && (Math.abs(nearPeakSc) > 0.0022 || Math.abs(farPeakSc) > 0.0024)) {
                const insideDir = Math.sign(Math.abs(nearPeakSc) > 0.0022 ? nearPeakSc : farPeakSc);
                passDir = insideDir !== 0 ? insideDir : lead.latDiff >= 0 ? -1 : 1;
              } else {
                passDir = lead.latDiff >= 0 ? -1 : 1;
              }

              const targetPassLane =
                passDir < 0
                  ? clamp(Math.min(lead.oLat - 3.0, (leftWall + lead.oLat - 1.15) * 0.5), -6.0, 6.0)
                  : clamp(Math.max(lead.oLat + 3.0, (rightWall + lead.oLat + 1.15) * 0.5), -6.0, 6.0);
              const rawOffset = targetPassLane - baseLineLane;
              const minCommit = passDir * Math.max(2.6, Math.abs(rawOffset));
              npc.lockedAvoidOffset = clamp(minCommit, -4.6, 4.6);
              npc.avoidLockTimer = 1.25;
              targetAvoid = npc.lockedAvoidOffset;
            }
          } else {
            // Both sides genuinely blocked (< 2.8 m corridor): only now reduce goalV
            nearestBlockingDist = lead.ahead;
            blockingSpeed = lead.speed;
          }
        }

        if (sideThreat > 0.45) {
          targetAvoid = emergencySideAvoid;
        }
      }

      if (currLat > 6.2 && targetAvoid > 0) targetAvoid = 0;
      if (currLat < -6.2 && targetAvoid < 0) targetAvoid = 0;

      npc.avoidOffset =
        npc.avoidLockTimer > 0
          ? damp(npc.avoidOffset, targetAvoid, 5.4, safeDt)
          : damp(npc.avoidOffset, targetAvoid, targetAvoid !== 0 ? 4.4 : 2.6, safeDt);

      const desiredLane = isLaunchPhase
        ? clamp(npc.spec.preferredLane, -6.2, 6.2)
        : Math.abs(currLat) > 6.8
          ? clamp(Math.sign(currLat) * 4.8, -6.2, 6.2)
          : clamp(baseLineLane + npc.avoidOffset, -6.2, 6.2);

      const aimX = targetWp.x + targetWp.rightX * desiredLane;
      const aimZ = targetWp.z + targetWp.rightZ * desiredLane;

      const dxAim = aimX - ctrl.pos.x;
      const dzAim = aimZ - ctrl.pos.z;
      const lookDist = Math.max(4.5, Math.hypot(dxAim, dzAim));
      const desiredYaw = Math.atan2(dxAim, dzAim);

      // Account for actual velocity heading + lateral edge correction so cars never drift wide off the track
      const cmdVel = ctrl.getCommandedVelocity();
      const velSpeed = Math.hypot(cmdVel.vx, cmdVel.vz);
      const actualTravelYaw = velSpeed > 4.0 ? Math.atan2(cmdVel.vx, cmdVel.vz) : ctrl.yaw;
      const travelBlendYaw = ctrl.yaw + wrapAngle(actualTravelYaw - ctrl.yaw) * 0.45;
      const alpha = wrapAngle(desiredYaw - travelBlendYaw);
      const latCorrection = Math.abs(currLat) > 6.2 ? clamp((desiredLane - currLat) * 0.055, -0.28, 0.28) : 0;

      // Required steering with curvature authority & responsiveness compensation
      const purePursuitSteerRad = Math.atan((2 * ctrl.spec.wheelbase * Math.sin(alpha)) / lookDist) * 1.16 + latCorrection;
      // Only counter-steer if oversteering beyond safe slip (> ~8.5 deg) or sliding opposite to turn
      const oversteerCounter =
        Math.abs(ctrl.slipAngleRad) > 0.15 && Math.sign(ctrl.slipAngleRad) === Math.sign(alpha)
          ? -(Math.abs(ctrl.slipAngleRad) - 0.15) * Math.sign(ctrl.slipAngleRad) * 0.35
          : 0;
      const desiredSteerRad = purePursuitSteerRad + oversteerCounter;

      const maxSteerRad = ctrl.spec.maxSteerDeg * DEG2RAD;
      const baseSteerSpeedFactor = 0.55 + 0.45 * Math.exp(-absSpeed / 32.0);
      const brakeTurnAuthority = npc.lastInput.brake > 0.1 && ctrl.speed > 2.0 ? 0.79 * npc.lastInput.brake : 0;
      const steerSpeedFactor = Math.max(baseSteerSpeedFactor, brakeTurnAuthority);
      const shapedTarget = clamp(desiredSteerRad / Math.max(0.05, maxSteerRad * steerSpeedFactor), -1, 1);
      const absShaped = Math.abs(shapedTarget);
      const rawMagnitude = (Math.sqrt(0.38 * 0.38 + 4 * 0.62 * absShaped) - 0.38) / (2 * 0.62);
      const steerInput = Math.sign(shapedTarget) * clamp(rawMagnitude, 0, 1);

      let npcInput: CarInputState;
      if (!raceStarted) {
        npc.stuckTimer = 0;
        npc.reverseTimer = 0;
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
            npc.reverseTimer = 0.75;
            npc.stuckTimer = 0;
          }
        } else {
          npc.stuckTimer = Math.max(0, npc.stuckTimer - safeDt * 2.0);
        }

        if (npc.reverseTimer > 0) {
          npc.reverseTimer = Math.max(0, npc.reverseTimer - safeDt);
          npcInput = {
            throttle: 0,
            brake: 0.85,
            steerInput: clamp(-Math.sign(alpha || currLat || 1) * 0.85, -1, 1),
            handbrake: false,
            revBlip: false,
          };
        } else {
          let goalV = Math.max(20.0, Math.min(effectiveTopSpeed, minEntrySpeed));
          if (!isLaunchPhase && nearestBlockingDist < 15.0 && ctrl.speed > blockingSpeed + 1.2) {
            const gapRatio = clamp((nearestBlockingDist - 4.0) / 11.0, 0, 1);
            const trafficCap = Math.max(15.0, blockingSpeed * (0.88 + 0.12 * gapRatio));
            goalV = Math.min(goalV, trafficCap);
          }
          if (Math.abs(currLat) > 6.6) {
            goalV *= clamp(1.0 - (Math.abs(currLat) - 6.6) * 0.12, 0.62, 0.94);
          }

          const speedDiff = goalV - ctrl.speed;
          let throttle = 0;
          let brake = 0;
          if (speedDiff > (hasSlipstream ? 0.65 : 1.2)) {
            throttle = 1.0;
          } else if (speedDiff > 0) {
            const slipBoost = hasSlipstream ? 0.15 : 0;
            throttle = clamp(0.48 + slipBoost + (speedDiff / 1.2) * 0.52, 0.48, 1.0);
          } else if (speedDiff >= -0.8) {
            throttle = clamp(0.32 + speedDiff * 0.40, 0, 0.32);
          } else {
            brake = clamp((-speedDiff - 0.8) / 5.2, 0.18, 1.0);
          }

          // Trail Braking: when approaching/entering a corner with speedDiff < -3.5 m/s,
          // apply brake = 1.0 on the straight and smoothly reduce brake (0.15 to 0.45) as steering begins towards apex.
          const isApproachingCorner = minEntrySpeed < effectiveTopSpeed - 4.0 && speedDiff < -3.5;
          const cornerEntryProgress = clamp((30 - lookSteps * segLen) / 30, 0, 1);
          if (isApproachingCorner && Math.abs(steerInput) > 0.08 && cornerEntryProgress > 0) {
            const trailBrakeWeight = clamp(0.45 - Math.abs(steerInput) * 0.30, 0.15, 0.45);
            brake = Math.max(brake, trailBrakeWeight);
            throttle = 0;
          }

          // Traction Control on Exit: if |ctrl.slipAngleRad| > 0.14 rad, limit throttle (0.55 to 0.85) until wheels align
          const absSlipRad = Math.abs(ctrl.slipAngleRad);
          if (absSlipRad > 0.14 && throttle > 0.3) {
            const slipExcess = clamp((absSlipRad - 0.14) / 0.18, 0, 1);
            const maxAllowedThrottle = 0.85 - slipExcess * 0.30; // 0.85 down to 0.55
            throttle = Math.min(throttle, maxAllowedThrottle);
          }

          npcInput = {
            throttle,
            brake,
            steerInput,
            handbrake: false,
            revBlip: false,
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
      if (telemetry.gear > npc.lastGear && npc.lastInput.throttle > 0.35) {
        npc.heatBurst = 1.0;
      } else {
        npc.heatBurst = Math.max(0, npc.heatBurst - safeDt * 3.8);
      }
      npc.lastGear = telemetry.gear;

      const groundDeltaY = driveSurfaceHeightAt(ctrl.pos.x, ctrl.pos.z).y - ctrl.rig.root.position.y;
      npc.blobShadow.position.y = Math.max(0.015, groundDeltaY + 0.02);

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
      const driftFactor =
        absSpd > 4.5 && ctrl.slipRatio > 0.16 ? clamp((ctrl.slipRatio - 0.14) / 0.72, 0, 1) : 0;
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
        entry.heatBurst = n.heatBurst;
      }
    }
    this.exhaustSourcesBuf.length = this.npcs.length;
    return this.exhaustSourcesBuf;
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
    this.destructibleCollidersBuf = [];
    this.telemetryDotsBuf = [];
    this.audioSourcesBuf = [];
  }
}
