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
    baseTopSpeedMs: 56.5,
    cornerSkill: 1.12,
    preferredLane: 2.6, // +right = -X side (matches startX -3.0, zero crossing!)
  },
  {
    id: 2,
    name: 'Plum Fury #44',
    cssHex: '#a855f7',
    startX: 3.0,
    startZ: 9.5,
    baseTopSpeedMs: 54.5,
    cornerSkill: 1.07,
    preferredLane: -2.6, // -right = +X side (matches startX +3.0, zero crossing!)
  },
  {
    id: 3,
    name: 'Venom #08',
    cssHex: '#84cc16',
    startX: -3.0,
    startZ: -6.5,
    baseTopSpeedMs: 52.5,
    cornerSkill: 1.03,
    preferredLane: 2.2, // +right = -X side (matches startX -3.0, zero crossing!)
  },
  {
    id: 4,
    name: 'Cobalt #23',
    cssHex: '#3b82f6',
    startX: 3.0,
    startZ: -11.5,
    baseTopSpeedMs: 50.5,
    cornerSkill: 0.99,
    preferredLane: -2.2, // -right = +X side (matches startX +3.0, zero crossing!)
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
  avoidOffset: number;
  completedLaps: number;
  lapProgress: number;
  prevLapProgress: number;
  checkpointMask: number;
  lastInput: CarInputState;
  lastRpm: number;
  lastGear: number;
  heatBurst: number;
}

export class NpcRacerManager {
  private npcs: NpcCarInstance[] = [];
  private exhaustSourcesBuf: ExhaustVehicleSource[] = [];
  private destructibleCollidersBuf: DestructibleVehicleCollider[] = [];
  private telemetryDotsBuf: NpcTelemetryDot[] = [];
  private readonly totalLen = getCircuitLength();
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

      const blobShadow = criarSombraContato(scene, 2.65, 5.45);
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
        Math.abs(spec.startX) <= 44 &&
        Math.abs(spec.startZ) <= 44;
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
        avoidOffset: 0,
        completedLaps: 0,
        lapProgress: startInfo.progress > 0.85 ? startInfo.progress - 1 : startInfo.progress,
        prevLapProgress: startInfo.progress,
        checkpointMask: 0,
        lastInput: idleInput,
        lastRpm: 840,
        lastGear: 1,
        heatBurst: 0,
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
        Math.abs(npc.controller.pos.x - playerX) <= 44 &&
        Math.abs(npc.controller.pos.z - playerZ) <= 44;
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
      npc.avoidOffset = 0;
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

      // Competitive pace adjustment (catch-up when trailing far behind, slight cap if way ahead)
      const npcTotalProg = npc.completedLaps + npc.lapProgress;
      const progDiff = this.playerTotalProgress - npcTotalProg;
      const paceMult =
        this.raceElapsed > 4.0
          ? progDiff > 0.015
            ? 1.0 + clamp((progDiff - 0.015) * 2.4, 0, 0.14)
            : progDiff < -0.055
              ? 1.0 - clamp((-progDiff - 0.055) * 0.8, 0, 0.05)
              : 1.0
          : 1.0;

      const maxCarTop = ctrl.spec.gearMaxSpeeds[3];
      const effectiveTopSpeed = clamp(npc.spec.baseTopSpeedMs * paceMult, 36, maxCarTop);

      npc.trackIdx = findNearestWaypointIdx(ctrl.pos.x, ctrl.pos.z, npc.trackIdx);
      const currWp = TRACK_WAYPOINTS[npc.trackIdx];
      const currLat = (ctrl.pos.x - currWp.x) * currWp.rightX + (ctrl.pos.z - currWp.z) * currWp.rightZ;

      // Safety recovery only if violently knocked past the runoff verge
      if (Math.abs(currLat) > 8.6) {
        const clampedLat = clamp(currLat, -5.8, 5.8);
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
      const lookMeters = isLaunchPhase ? 16.0 : 12.0 + Math.min(18.0, absSpeed * 0.36);
      const lookSteps = Math.max(2, Math.round(lookMeters / segLen));
      const targetWp = TRACK_WAYPOINTS[(npc.trackIdx + lookSteps) % n];

      // Sample upcoming track curvature 8m..135m ahead with real braking-distance entry speed
      let minEntrySpeed = effectiveTopSpeed;
      const maxCheckSteps = Math.round(135 / segLen);
      const maxLatGrip = 17.6 * (0.86 + npc.spec.cornerSkill * 0.14) * Math.min(1.06, paceMult);
      const comfortBrake = 13.8;
      for (let k = 2; k <= maxCheckSteps; k += 2) {
        const w = TRACK_WAYPOINTS[(npc.trackIdx + k) % n];
        if (w.curvature > 0.0020) {
          const radius = 1 / w.curvature;
          const apexV = Math.sqrt(maxLatGrip * radius);
          const distAhead = Math.max(0, k * segLen - 10.0);
          const entryV = Math.sqrt(apexV * apexV + 2 * comfortBrake * distAhead);
          if (entryV < minEntrySpeed) minEntrySpeed = entryV;
        }
      }

      // Track-frame obstacle & side-by-side avoidance
      let targetAvoid = 0;
      let nearestBlockingDist = 999;
      let blockingSpeed = effectiveTopSpeed;

      if (!isLaunchPhase) {
        let highestThreat = 0;
        const checkObstacleCar = (ox: number, oz: number, oSpeed: number) => {
          const dx = ox - ctrl.pos.x;
          const dz = oz - ctrl.pos.z;
          const ahead = dx * currWp.tanX + dz * currWp.tanZ;
          const latDiff = dx * currWp.rightX + dz * currWp.rightZ;
          const absLat = Math.abs(latDiff);

          if (ahead >= -3.8 && ahead <= 3.8 && absLat < 3.1) {
            const threat = (3.1 - absLat) * 1.4;
            if (threat > highestThreat) {
              highestThreat = threat;
              const pushSign = latDiff >= 0 ? -1 : 1;
              targetAvoid = pushSign * 2.2;
            }
          } else if (ahead > 3.8 && ahead < 26.0 && absLat < 2.8) {
            if (ahead < nearestBlockingDist) {
              nearestBlockingDist = ahead;
              blockingSpeed = oSpeed;
            }
            const threat = (26.0 - ahead) / 22.0;
            if (threat > highestThreat && ctrl.speed >= oSpeed - 3.0) {
              highestThreat = threat;
              const spaceLeft = currLat + 4.8;
              const spaceRight = 4.8 - currLat;
              let passDir = latDiff >= 0 ? -1 : 1;
              if (passDir < 0 && spaceLeft < 2.2 && spaceRight > 2.2) passDir = 1;
              if (passDir > 0 && spaceRight < 2.2 && spaceLeft > 2.2) passDir = -1;
              targetAvoid = passDir * 2.9;
            }
          }
        };

        checkObstacleCar(playerPos.x, playerPos.z, playerPos.speed);
        for (let j = 0; j < this.npcs.length; j++) {
          if (i !== j) {
            checkObstacleCar(this.npcs[j].controller.pos.x, this.npcs[j].controller.pos.z, this.npcs[j].controller.speed);
          }
        }
      }

      npc.avoidOffset = damp(npc.avoidOffset, targetAvoid, targetAvoid !== 0 ? 3.4 : 2.0, safeDt);

      const desiredLane = isLaunchPhase
        ? clamp(npc.spec.preferredLane, -4.4, 4.4)
        : Math.abs(currLat) > 4.6
          ? clamp(currLat * 0.35, -2.5, 2.5)
          : clamp(npc.laneOffset + npc.avoidOffset, -4.5, 4.5);

      const aimX = targetWp.x + targetWp.rightX * desiredLane;
      const aimZ = targetWp.z + targetWp.rightZ * desiredLane;

      const dxAim = aimX - ctrl.pos.x;
      const dzAim = aimZ - ctrl.pos.z;
      const lookDist = Math.max(4.5, Math.hypot(dxAim, dzAim));
      const desiredYaw = Math.atan2(dxAim, dzAim);
      const alpha = wrapAngle(desiredYaw - ctrl.yaw);

      // Compute steering wheel demand and invert player steering curve so AI obeys identical steering authority & grip
      const purePursuitSteerRad = Math.atan((2 * ctrl.spec.wheelbase * Math.sin(alpha)) / lookDist);
      const counterSteerRad =
        Math.abs(ctrl.slipAngleRad) > 0.05 ? -ctrl.slipAngleRad * 0.42 : 0;
      const desiredSteerRad = purePursuitSteerRad + counterSteerRad;

      const maxSteerRad = ctrl.spec.maxSteerDeg * DEG2RAD;
      const steerSpeedFactor = 0.41 + 0.59 * Math.exp(-absSpeed / 25.5);
      const shapedTarget = clamp(desiredSteerRad / Math.max(0.05, maxSteerRad * steerSpeedFactor), -1, 1);
      const absShaped = Math.abs(shapedTarget);
      const rawMagnitude = (Math.sqrt(0.48 * 0.48 + 4 * 0.52 * absShaped) - 0.48) / (2 * 0.52);
      const steerInput = Math.sign(shapedTarget) * clamp(rawMagnitude, 0, 1);

      let npcInput: CarInputState;
      if (!raceStarted) {
        npcInput = {
          throttle: 0,
          brake: 0,
          steerInput: 0,
          handbrake: true,
          revBlip: false,
        };
      } else {
        let goalV = Math.max(15.5, Math.min(effectiveTopSpeed, minEntrySpeed));
        if (!isLaunchPhase && nearestBlockingDist < 12.0 && ctrl.speed > blockingSpeed + 1.5) {
          const gapRatio = clamp((nearestBlockingDist - 4.0) / 8.0, 0, 1);
          const trafficCap = Math.max(12.0, blockingSpeed * (0.86 + 0.14 * gapRatio));
          goalV = Math.min(goalV, trafficCap);
        }
        if (Math.abs(currLat) > 6.2) {
          goalV *= 0.82;
        }

        const speedDiff = goalV - ctrl.speed;
        let throttle = 0;
        let brake = 0;
        if (speedDiff > 0.45) {
          throttle = clamp(speedDiff / 3.6, 0.28, 1.0);
        } else if (speedDiff >= -0.9) {
          throttle = clamp(0.18 + speedDiff * 0.18, 0, 0.45);
        } else {
          brake = clamp((-speedDiff - 0.9) / 7.5, 0.18, 1.0);
        }

        npcInput = {
          throttle,
          brake,
          steerInput,
          handbrake: false,
          revBlip: false,
        };
      }

      npc.lastInput = npcInput;
      ctrl.prePhysicsStep(safeDt, npcInput, NPC_FLAGS);
    }
  }

  public postPhysicsSync(dt: number) {
    const safeDt = Math.min(dt, 0.05);
    const n = TRACK_WAYPOINTS.length;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      const ctrl = npc.controller;
      const telemetry = ctrl.postPhysicsSync(safeDt, npc.lastInput, NPC_FLAGS, this.isSoftwareGl);
      npc.lastRpm = telemetry.rpm;
      if (telemetry.gear > npc.lastGear && npc.lastInput.throttle > 0.35) {
        npc.heatBurst = 1.0;
      } else {
        npc.heatBurst = Math.max(0, npc.heatBurst - safeDt * 3.8);
      }
      npc.lastGear = telemetry.gear;

      const groundDeltaY = driveSurfaceHeightAt(ctrl.pos.x, ctrl.pos.z).y - ctrl.rig.root.position.y;
      npc.blobShadow.position.y = Math.max(0.02, groundDeltaY + 0.02);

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

  public dispose() {
    for (const npc of this.npcs) {
      npc.blobShadow.dispose();
      npc.controller.dispose();
    }
    this.npcs = [];
    this.exhaustSourcesBuf = [];
    this.destructibleCollidersBuf = [];
    this.telemetryDotsBuf = [];
  }
}
